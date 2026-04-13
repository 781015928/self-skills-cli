#!/usr/bin/env node

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

const VERSION_RE = /\bv\d+\.\d+\.\d+\b/i;
const SEMVER_RE = /^v(\d+)\.(\d+)\.(\d+)$/i;
const ALLOWED_EXTENSIONS = new Set(['.md', '.mdx', '.txt', '.tsx', '.ts', '.jsx', '.js', '.css']);
const DEFAULTS = {
  designRoot: 'design',
  docsRoot: 'docs',
  outputRoot: 'docs/unified',
  mode: 'reliable_latest',
  reliableThreshold: 6
};

const MULTI_VALUE_SLOTS = new Set(['design.artifacts', 'verification.checks']);

const SLOT_TOPIC_WEIGHTS = {
  'identity.baseline': { versions: 140, prd: 100, design: 40 },
  'identity.target': { versions: 140, prd: 100, design: 40 },
  goal: { versions: 130, prd: 110, design: 70 },
  'scope.changed': { versions: 120, prd: 115, design: 70, backend: 80 },
  'scope.preserved': { versions: 110, prd: 115, design: 60, backend: 70 },
  'scope.non_goals': { versions: 120, prd: 90 },
  'design.layout': { design: 140, prd: 80, versions: 50 },
  'design.interaction': { design: 140, prd: 90, versions: 50 },
  'design.artifacts': { design: 120 },
  'backend.api': { backend: 140, prd: 80, versions: 40 },
  'backend.data': { backend: 140, prd: 80, versions: 40 },
  'execution.tasks': { tasks: 150, handoffs: 90, release: 40 },
  'execution.handoff': { handoffs: 150, tasks: 60 },
  'execution.release': { release: 150, checks: 60 },
  'verification.checks': { checks: 160, release: 90, tasks: 30 },
  risks: { versions: 110, prd: 90, release: 80, checks: 50 },
  open_gaps: { handoffs: 140, checks: 70, release: 50 }
};

const ROLE_WEIGHT = {
  primary: 300,
  supplemental: 200,
  execution: 150,
  historical: 50
};

const ORIGIN_WEIGHT = {
  target: 60,
  ancestor: 25,
  global: 10
};

function toPosix(value) {
  return value.split(path.sep).join('/');
}

function normalizeWhitespace(value) {
  return value.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
}

function normalizeHeading(value) {
  return value.trim().toLowerCase();
}

function normalizeTextKey(value) {
  return normalizeWhitespace(value).replace(/\s+/g, ' ');
}

function compareSemver(left, right) {
  const leftMatch = SEMVER_RE.exec(left);
  const rightMatch = SEMVER_RE.exec(right);
  if (!leftMatch || !rightMatch) {
    return left.localeCompare(right);
  }

  for (let index = 1; index <= 3; index += 1) {
    const difference = Number(leftMatch[index]) - Number(rightMatch[index]);
    if (difference !== 0) {
      return difference;
    }
  }

  return 0;
}

function sortVersions(versions) {
  return [...versions].sort(compareSemver);
}

function detectVersion(value) {
  const match = value.match(VERSION_RE);
  return match ? match[0] : null;
}

function isPathInside(targetPath, candidatePath) {
  const relative = path.relative(targetPath, candidatePath);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function ensureDir(targetPath) {
  await fs.mkdir(targetPath, { recursive: true });
}

function resolveOutputRoot(repoRoot, outputRoot) {
  return path.isAbsolute(outputRoot) ? outputRoot : path.join(repoRoot, outputRoot);
}

async function readUtf8(filePath) {
  return fs.readFile(filePath, 'utf8');
}

async function writeJson(filePath, value) {
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

async function sha1File(filePath) {
  const content = await fs.readFile(filePath);
  return crypto.createHash('sha1').update(content).digest('hex');
}

function classifyTopic(relativePath, designRoot, docsRoot) {
  const designPrefix = `${toPosix(designRoot)}/`;
  const docsPrefix = `${toPosix(docsRoot)}/`;

  if (relativePath === toPosix(designRoot) || relativePath.startsWith(designPrefix)) {
    return 'design';
  }

  if (relativePath === toPosix(docsRoot) || relativePath.startsWith(docsPrefix)) {
    const segments = relativePath.split('/');
    return segments[1] || 'docs';
  }

  return 'other';
}

function classifyRole(relativePath, topic) {
  if (relativePath === 'design/README.md') {
    return 'primary';
  }

  if (topic === 'versions' || topic === 'prd') {
    return 'primary';
  }

  if (topic === 'tasks' || topic === 'handoffs' || topic === 'release' || topic === 'checks') {
    return 'execution';
  }

  if (topic === 'whitepaper' || topic === 'unified') {
    return 'historical';
  }

  return 'supplemental';
}

async function readMarkdownTitle(filePath) {
  const text = await readUtf8(filePath);
  const match = text.match(/^#\s+(.+)$/m);
  return match ? match[1].trim() : null;
}

function bodyAfterTitle(text) {
  return normalizeWhitespace(text.replace(/^#\s+.+$/m, '').trim());
}

function parseMarkdownSections(text) {
  const sections = new Map();
  let currentTitle = '__body__';
  let currentLines = [];

  const flush = () => {
    const value = normalizeWhitespace(currentLines.join('\n'));
    if (!value) {
      currentLines = [];
      return;
    }

    const key = normalizeHeading(currentTitle);
    const existing = sections.get(key);
    sections.set(key, existing ? `${existing}\n\n${value}` : value);
    currentLines = [];
  };

  for (const line of text.split(/\r?\n/)) {
    const headingMatch = /^(#{1,3})\s+(.+?)\s*$/.exec(line);
    if (headingMatch) {
      flush();
      currentTitle = headingMatch[2];
      continue;
    }

    currentLines.push(line);
  }

  flush();
  return sections;
}

function getSection(sections, titles) {
  for (const title of titles) {
    const value = sections.get(normalizeHeading(title));
    if (value) {
      return value;
    }
  }

  return null;
}

function collectSections(sections, matcher) {
  const values = [];
  for (const [title, body] of sections.entries()) {
    if (title === '__body__') {
      continue;
    }

    if (matcher(title)) {
      values.push(body);
    }
  }
  return values;
}

function extractVersionFromSection(sectionText) {
  if (!sectionText) {
    return null;
  }

  const match = sectionText.match(VERSION_RE);
  return match ? match[0] : null;
}

function compactCheckDocument(title, text) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('- '));

  const values = new Map();
  for (const line of lines) {
    const match = /^-\s+([^:]+):\s*(.+)$/.exec(line);
    if (match) {
      values.set(normalizeHeading(match[1]), match[2].trim());
    }
  }

  const verdict = values.get('pass verdict');
  const goal = values.get('review goal');
  const findings = values.get('findings');
  const fixes = values.get('required fixes');
  const parts = [
    title ? `${title}` : null,
    verdict ? `verdict: ${verdict}` : null,
    goal ? `goal: ${goal}` : null,
    findings ? `findings: ${findings}` : null,
    fixes ? `required fixes: ${fixes}` : null
  ].filter(Boolean);

  return parts.length > 0 ? `- ${parts.join(' | ')}` : null;
}

function joinSections(values) {
  const joined = values
    .filter((value) => typeof value === 'string' && value.trim().length > 0)
    .map((value) => normalizeWhitespace(value))
    .filter(Boolean)
    .join('\n\n');
  return joined || null;
}

function originForDocument(document, targetVersion, ancestorDepths) {
  if (document.version === targetVersion) {
    return { origin: 'target', depth: 0 };
  }

  if (document.version && ancestorDepths.has(document.version)) {
    return { origin: 'ancestor', depth: ancestorDepths.get(document.version) };
  }

  if (!document.version) {
    return { origin: 'global', depth: null };
  }

  return null;
}

function filenameBonus(relativePath) {
  if (relativePath.includes('version-brief')) {
    return 40;
  }

  if (relativePath.includes('version-charter')) {
    return 30;
  }

  if (relativePath.includes('delta-prd') || relativePath.includes('/prd/')) {
    return 25;
  }

  if (relativePath.includes('release-plan')) {
    return 20;
  }

  if (relativePath.includes('task-list')) {
    return 20;
  }

  return 0;
}

function scoreClaim(document, slot, origin, depth = null) {
  const topicWeights = SLOT_TOPIC_WEIGHTS[slot] || {};
  const topicWeight = topicWeights[document.topic] || 0;
  const originWeight =
    origin === 'ancestor'
      ? Math.max(5, ORIGIN_WEIGHT.ancestor - (Math.max(depth || 1, 1) - 1) * 5)
      : (ORIGIN_WEIGHT[origin] || 0);
  return (
    (ROLE_WEIGHT[document.role] || 0) +
    topicWeight +
    originWeight +
    filenameBonus(document.path)
  );
}

function pushClaim(claims, slot, text, document, originInfo) {
  const cleaned = normalizeWhitespace(text || '');
  if (!cleaned) {
    return;
  }

  claims.push({
    slot,
    text: cleaned,
    source_id: document.id,
    source_path: document.path,
    topic: document.topic,
    role: document.role,
    version: document.version,
    origin: originInfo.origin,
    depth: originInfo.depth,
    score: scoreClaim(document, slot, originInfo.origin, originInfo.depth)
  });
}

function extractClaimsFromMarkdown(document, text, targetVersion, ancestorDepths) {
  const originInfo = originForDocument(document, targetVersion, ancestorDepths);
  if (!originInfo) {
    return [];
  }

  const claims = [];
  const sections = parseMarkdownSections(text);
  const relativePath = document.path.toLowerCase();
  const title = document.title || '';

  if (document.topic === 'versions') {
    pushClaim(
      claims,
      'identity.baseline',
      extractVersionFromSection(getSection(sections, ['Baseline Version'])),
      document,
      originInfo
    );
    pushClaim(
      claims,
      'identity.target',
      extractVersionFromSection(getSection(sections, ['Target Version'])) || document.version,
      document,
      originInfo
    );
    pushClaim(claims, 'goal', getSection(sections, ['Version Goal', 'Goal']), document, originInfo);
    pushClaim(
      claims,
      'scope.changed',
      getSection(sections, ['Increment Summary', 'What Changes', 'User-Visible Changes']),
      document,
      originInfo
    );
    pushClaim(
      claims,
      'scope.non_goals',
      getSection(sections, ['Non-Goals']),
      document,
      originInfo
    );
    pushClaim(
      claims,
      'scope.preserved',
      getSection(sections, ['Compatibility Expectations', 'What Stays The Same']),
      document,
      originInfo
    );
    pushClaim(
      claims,
      'risks',
      getSection(sections, ['Release Risk Notes', 'Risks']),
      document,
      originInfo
    );
  } else if (document.topic === 'prd') {
    pushClaim(
      claims,
      'identity.baseline',
      extractVersionFromSection(getSection(sections, ['Baseline', 'Baseline Version'])),
      document,
      originInfo
    );
    pushClaim(
      claims,
      'identity.target',
      extractVersionFromSection(getSection(sections, ['Target'])) || document.version,
      document,
      originInfo
    );
    pushClaim(
      claims,
      'scope.changed',
      getSection(sections, ['Changed Capabilities']),
      document,
      originInfo
    );
    pushClaim(
      claims,
      'scope.preserved',
      getSection(sections, ['Preserved Behavior', 'What Stays The Same']),
      document,
      originInfo
    );
    pushClaim(
      claims,
      'design.interaction',
      joinSections(collectSections(sections, (sectionTitle) => sectionTitle.includes('flow'))),
      document,
      originInfo
    );
  } else if (document.topic === 'design') {
    pushClaim(
      claims,
      'design.layout',
      getSection(sections, ['Primary Layout']),
      document,
      originInfo
    );
    pushClaim(
      claims,
      'design.interaction',
      getSection(sections, ['Interaction Rules', 'Core Screens']),
      document,
      originInfo
    );
  } else if (document.topic === 'backend') {
    const mainBody =
      joinSections([
        getSection(sections, ['Added']),
        getSection(sections, ['Changed']),
        getSection(sections, ['Removed'])
      ]) || bodyAfterTitle(text);

    if (relativePath.includes('api')) {
      pushClaim(claims, 'backend.api', mainBody, document, originInfo);
    } else if (relativePath.includes('database') || relativePath.includes('data')) {
      pushClaim(claims, 'backend.data', mainBody, document, originInfo);
    }
  } else if (document.topic === 'tasks') {
    pushClaim(claims, 'execution.tasks', bodyAfterTitle(text), document, originInfo);
  } else if (document.topic === 'handoffs') {
    pushClaim(claims, 'execution.handoff', bodyAfterTitle(text), document, originInfo);
    pushClaim(
      claims,
      'open_gaps',
      joinSections([
        getSection(sections, ['Pending Tasks']),
        getSection(sections, ['Blockers']),
        getSection(sections, ['Next Action'])
      ]),
      document,
      originInfo
    );
  } else if (document.topic === 'release') {
    pushClaim(
      claims,
      'execution.release',
      joinSections([
        getSection(sections, ['Version Scope Summary']),
        getSection(sections, ['Deployment Steps']),
        getSection(sections, ['Migration Steps']),
        getSection(sections, ['Rollback Plan'])
      ]) || bodyAfterTitle(text),
      document,
      originInfo
    );
    pushClaim(
      claims,
      'verification.checks',
      getSection(sections, ['Smoke-Test Checklist']),
      document,
      originInfo
    );
    pushClaim(
      claims,
      'risks',
      getSection(sections, ['Known Limitations', 'Risks']),
      document,
      originInfo
    );
  } else if (document.topic === 'checks') {
    pushClaim(
      claims,
      'verification.checks',
      compactCheckDocument(title, text),
      document,
      originInfo
    );
  }

  return claims;
}

function extractClaimsFromCodeArtifact(document, targetVersion, ancestorDepths) {
  const originInfo = originForDocument(document, targetVersion, ancestorDepths);
  if (!originInfo || document.topic !== 'design') {
    return [];
  }

  return [
    {
      slot: 'design.artifacts',
      text: `- ${document.path}`,
      source_id: document.id,
      source_path: document.path,
      topic: document.topic,
      role: document.role,
      version: document.version,
      origin: originInfo.origin,
      depth: originInfo.depth,
      score: scoreClaim(document, 'design.artifacts', originInfo.origin, originInfo.depth)
    }
  ];
}

function groupClaimsBySlot(claims) {
  const groups = new Map();
  for (const claim of claims) {
    if (!groups.has(claim.slot)) {
      groups.set(claim.slot, []);
    }
    groups.get(claim.slot).push(claim);
  }
  return groups;
}

function dedupeClaims(slotClaims) {
  const byText = new Map();
  for (const claim of slotClaims) {
    const key = normalizeTextKey(claim.text);
    const existing = byText.get(key);
    if (!existing || claim.score > existing.score) {
      byText.set(key, claim);
    }
  }
  return [...byText.values()].sort((left, right) => right.score - left.score);
}

function buildConflictsAndSources(claims) {
  const sources = {};
  const conflicts = [];
  const winners = {};

  for (const [slot, slotClaims] of groupClaimsBySlot(claims)) {
    const candidates = dedupeClaims(slotClaims);
    if (candidates.length === 0) {
      continue;
    }

    if (MULTI_VALUE_SLOTS.has(slot)) {
      const winner =
        candidates.length === 1
          ? candidates[0]
          : {
              ...candidates[0],
              source_id: 'multiple',
              source_path: '[multiple sources]',
              text: candidates.map((candidate) => candidate.text).join('\n')
            };
      winners[slot] = winner;
      sources[slot] = { winner, candidates };
      continue;
    }

    const winner = candidates[0];
    winners[slot] = winner;
    sources[slot] = { winner, candidates };

    if (candidates.length === 1) {
      continue;
    }

    const second = candidates[1];
    const unresolved = winner.score === second.score && winner.text !== second.text;
    conflicts.push({
      slot,
      type: unresolved ? 'priority_tie' : 'resolved_by_priority',
      status: unresolved ? 'unresolved' : 'resolved',
      winner: unresolved ? null : winner,
      candidates,
      reason: unresolved
        ? 'Top-ranked candidates tied on score with different text.'
        : 'Lower-priority values were overridden.'
    });
  }

  return { winners, sources, conflicts };
}

function buildCompleteness(documents, versions) {
  const result = {};

  for (const version of versions) {
    const docs = documents.filter((document) => document.version === version);
    const hasBrief = docs.some((document) => document.path.includes('/version-brief.md'));
    const hasCharter = docs.some((document) => document.path.includes('/version-charter.md'));
    const hasPrd = docs.some((document) => document.topic === 'prd');
    const hasDesign = docs.some((document) => document.topic === 'design');
    const hasBackend = docs.some((document) => document.topic === 'backend');
    const hasRelease = docs.some((document) => document.topic === 'release');
    const hasTasks = docs.some((document) => document.topic === 'tasks');
    const hasChecks = docs.some((document) => document.topic === 'checks');

    const score =
      (hasBrief ? 2 : 0) +
      (hasCharter ? 1 : 0) +
      (hasPrd ? 2 : 0) +
      (hasDesign ? 1 : 0) +
      (hasBackend ? 1 : 0) +
      (hasRelease ? 1 : 0) +
      (hasTasks ? 1 : 0) +
      (hasChecks ? 1 : 0);

    result[version] = {
      score,
      max_score: 10,
      has_brief: hasBrief,
      has_charter: hasCharter,
      has_prd: hasPrd,
      has_design: hasDesign,
      has_backend: hasBackend,
      has_release: hasRelease,
      has_tasks: hasTasks,
      has_checks: hasChecks,
      document_count: docs.length
    };
  }

  return result;
}

function parseLineage(documents, versions) {
  const edges = [];
  const byTarget = new Map();

  for (const document of documents) {
    if (document.topic !== 'versions' || !document.path.includes('/version-brief.md')) {
      continue;
    }

    const text = document.__content || '';
    const sections = parseMarkdownSections(text);
    const target = extractVersionFromSection(getSection(sections, ['Target Version'])) || document.version;
    const baseline = extractVersionFromSection(getSection(sections, ['Baseline Version']));

    if (target && baseline) {
      byTarget.set(target, {
        target,
        baseline,
        source_id: document.id,
        inferred: false
      });
    }
  }

  const sortedVersions = sortVersions(versions);
  for (let index = 0; index < sortedVersions.length; index += 1) {
    const version = sortedVersions[index];
    if (!byTarget.has(version) && index > 0) {
      byTarget.set(version, {
        target: version,
        baseline: sortedVersions[index - 1],
        source_id: null,
        inferred: true
      });
    }
  }

  for (const version of sortedVersions) {
    const edge = byTarget.get(version);
    if (edge) {
      edges.push(edge);
    }
  }

  return { versions: sortedVersions, edges };
}

function collectAncestors(targetVersion, lineage) {
  const parentByTarget = new Map(lineage.edges.map((edge) => [edge.target, edge.baseline]));
  const ancestors = [];
  const seen = new Set();
  let current = parentByTarget.get(targetVersion);

  while (current && !seen.has(current)) {
    ancestors.push(current);
    seen.add(current);
    current = parentByTarget.get(current);
  }

  return ancestors;
}

function chooseTargetVersion({ explicitTarget, mode, versions, completeness, threshold }) {
  if (explicitTarget) {
    return explicitTarget;
  }

  const sorted = sortVersions(versions);
  const declaredLatest = sorted.at(-1) || null;
  let reliableLatest = null;

  for (const version of [...sorted].reverse()) {
    const summary = completeness[version];
    if (!summary) {
      continue;
    }

    if (summary.score >= threshold && summary.has_brief && (summary.has_prd || summary.has_charter)) {
      reliableLatest = version;
      break;
    }
  }

  if (!reliableLatest) {
    reliableLatest = [...sorted]
      .sort((left, right) => (completeness[right]?.score || 0) - (completeness[left]?.score || 0))
      .at(0) || null;
  }

  if (mode === 'declared_latest') {
    return { declaredLatest, reliableLatest, targetVersion: declaredLatest };
  }

  return { declaredLatest, reliableLatest, targetVersion: reliableLatest };
}

function computePackState({ targetVersion, declaredLatest, completeness, unresolvedConflictCount }) {
  const versionSummary = completeness[targetVersion] || { score: 0 };

  if (targetVersion !== declaredLatest) {
    return {
      state: 'stable-baseline',
      reliability: versionSummary.score >= 8 && unresolvedConflictCount === 0 ? 'high' : 'medium'
    };
  }

  if (versionSummary.score >= 8 && unresolvedConflictCount === 0) {
    return { state: 'complete', reliability: 'high' };
  }

  if (versionSummary.score >= 5) {
    return { state: 'partial-active', reliability: 'medium' };
  }

  return { state: 'partial-active', reliability: 'low' };
}

function markdownSection(title, value) {
  if (!value) {
    return `### ${title}\n\nNot established in the discovered sources.\n`;
  }

  return `### ${title}\n\n${value}\n`;
}

function buildUnifiedView({
  targetVersion,
  baselineVersion,
  declaredLatest,
  reliableLatest,
  completeness,
  selectedMode,
  winners,
  conflicts,
  lineage,
  sources
}) {
  const unresolvedConflicts = conflicts.filter((conflict) => conflict.status === 'unresolved');
  const missingSlots = [
    'goal',
    'scope.changed',
    'execution.release',
    'verification.checks'
  ].filter((slot) => !winners[slot]);

  const inheritedSlots = Object.entries(winners)
    .filter(([, winner]) => winner.origin === 'ancestor')
    .map(([slot]) => slot);

  const { state, reliability } = computePackState({
    targetVersion,
    declaredLatest,
    completeness,
    unresolvedConflictCount: unresolvedConflicts.length
  });

  const provenanceRows = Object.entries(sources)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(
      ([slot, data]) =>
        `| ${slot} | ${data.winner.source_path} | ${data.winner.origin} | ${data.winner.role} | ${data.winner.score} |`
    )
    .join('\n');

  const lineageLines = lineage.edges
    .map((edge) => `- ${edge.target} <= ${edge.baseline}${edge.inferred ? ' (inferred)' : ''}`)
    .join('\n');

  return `---
version: ${targetVersion}
baseline: ${baselineVersion || 'unknown'}
declared_latest: ${declaredLatest || 'unknown'}
reliable_latest: ${reliableLatest || 'unknown'}
selected_mode: ${selectedMode}
state: ${state}
reliability: ${reliability}
completeness_score: ${completeness[targetVersion]?.score || 0}
conflict_count: ${conflicts.length}
unresolved_conflict_count: ${unresolvedConflicts.length}
generated_at: ${new Date().toISOString()}
---

# Version Context Pack: ${targetVersion}

## Version Status

- Selected version: \`${targetVersion}\`
- Baseline version: \`${baselineVersion || 'unknown'}\`
- Declared latest: \`${declaredLatest || 'unknown'}\`
- Reliable latest: \`${reliableLatest || 'unknown'}\`
- Completeness: \`${completeness[targetVersion]?.score || 0}/${completeness[targetVersion]?.max_score || 10}\`
- Unresolved conflicts: \`${unresolvedConflicts.length}\`

## Canonical Summary

- Goal:
${winners.goal ? winners.goal.text : '- Not established in the discovered sources.'}

## Current Effective State

${markdownSection('Changed Scope', winners['scope.changed']?.text)}
${markdownSection('Preserved Behavior', winners['scope.preserved']?.text)}
${markdownSection('Non-Goals', winners['scope.non_goals']?.text)}

## Topic Deltas

${markdownSection('Design Layout', winners['design.layout']?.text)}
${markdownSection('Design Interaction', winners['design.interaction']?.text)}
${markdownSection('Design Artifacts', winners['design.artifacts']?.text)}
${markdownSection('Backend API', winners['backend.api']?.text)}
${markdownSection('Backend Data', winners['backend.data']?.text)}

## Execution And Verification

${markdownSection('Tasks', winners['execution.tasks']?.text)}
${markdownSection('Handoff', winners['execution.handoff']?.text)}
${markdownSection('Release', winners['execution.release']?.text)}
${markdownSection('Checks', winners['verification.checks']?.text)}

## Open Gaps And Conflicts

### Missing Required Slots

${missingSlots.length > 0 ? missingSlots.map((slot) => `- ${slot}`).join('\n') : '- none'}

### Inherited Slots

${inheritedSlots.length > 0 ? inheritedSlots.map((slot) => `- ${slot}`).join('\n') : '- none'}

### Unresolved Conflicts

${
  unresolvedConflicts.length > 0
    ? unresolvedConflicts.map((conflict) => `- ${conflict.slot}: ${conflict.reason}`).join('\n')
    : '- none'
}

## Provenance Summary

| slot | winner source | origin | role | score |
| --- | --- | --- | --- | --- |
${provenanceRows || '| none | none | none | none | 0 |'}

## Version Lineage

${lineageLines || '- none'}
`;
}

async function discoverDocuments(options) {
  const repoRoot = path.resolve(options.repoRoot);
  const designRoot = options.designRoot || DEFAULTS.designRoot;
  const docsRoot = options.docsRoot || DEFAULTS.docsRoot;
  const outputRoot = options.outputRoot || DEFAULTS.outputRoot;
  const includeRoots = [designRoot, docsRoot].map((root) => path.join(repoRoot, root));
  const outputRootAbsolute = resolveOutputRoot(repoRoot, outputRoot);
  const ignoredDirectories = new Set([
    path.join(repoRoot, '.git'),
    path.join(repoRoot, 'node_modules'),
    path.join(repoRoot, '.omx'),
    outputRootAbsolute
  ]);
  const filePaths = [];

  async function walk(currentPath) {
    if (ignoredDirectories.has(currentPath)) {
      return;
    }

    if (isPathInside(outputRootAbsolute, currentPath)) {
      return;
    }

    const entries = await fs.readdir(currentPath, { withFileTypes: true });
    const sortedEntries = entries.sort((left, right) => left.name.localeCompare(right.name));

    for (const entry of sortedEntries) {
      if (entry.name.startsWith('.')) {
        continue;
      }

      const entryPath = path.join(currentPath, entry.name);

      if (entry.isDirectory()) {
        await walk(entryPath);
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      if (!ALLOWED_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        continue;
      }

      filePaths.push(entryPath);
    }
  }

  for (const root of includeRoots) {
    if (await pathExists(root)) {
      await walk(root);
    }
  }

  filePaths.sort((left, right) => toPosix(path.relative(repoRoot, left)).localeCompare(toPosix(path.relative(repoRoot, right))));

  const documents = [];
  const versions = new Set();

  for (const filePath of filePaths) {
    const relativePath = toPosix(path.relative(repoRoot, filePath));
    const stats = await fs.stat(filePath);
    const topic = classifyTopic(relativePath, designRoot, docsRoot);
    const version = detectVersion(relativePath);
    const ext = path.extname(filePath).toLowerCase();
    const title = ext === '.md' || ext === '.mdx' ? await readMarkdownTitle(filePath) : null;
    const content = await readUtf8(filePath);

    if (version) {
      versions.add(version);
    }

    documents.push({
      id: `S${String(documents.length + 1).padStart(4, '0')}`,
      path: relativePath,
      topic,
      role: classifyRole(relativePath, topic),
      version,
      is_version_specific: Boolean(version && relativePath.includes(`/${version}/`)),
      title,
      ext,
      sha1: await sha1File(filePath),
      size: stats.size,
      mtime: Math.floor(stats.mtimeMs / 1000),
      __content: content
    });
  }

  return {
    generated_at: new Date().toISOString(),
    repo: repoRoot,
    versions: sortVersions(versions),
    documents
  };
}

async function writeDiscoveryManifest(discovery, options) {
  const outputRoot = resolveOutputRoot(
    path.resolve(options.repoRoot),
    options.outputRoot || DEFAULTS.outputRoot
  );
  await ensureDir(outputRoot);
  await writeJson(
    path.join(outputRoot, 'discovery-manifest.json'),
    {
      generated_at: discovery.generated_at,
      repo: discovery.repo,
      versions: discovery.versions,
      documents: discovery.documents.map(({ __content, ...document }) => document)
    }
  );
}

async function buildPack(options) {
  const discovery = await discoverDocuments(options);
  await writeDiscoveryManifest(discovery, options);

  const completeness = buildCompleteness(discovery.documents, discovery.versions);
  const lineage = parseLineage(discovery.documents, discovery.versions);
  const selected = chooseTargetVersion({
    explicitTarget: options.targetVersion || null,
    mode: options.mode || DEFAULTS.mode,
    versions: discovery.versions,
    completeness,
    threshold: Number(options.reliableThreshold || DEFAULTS.reliableThreshold)
  });

  const targetVersion = selected.targetVersion;
  if (!targetVersion) {
    throw new Error('No target version could be selected.');
  }

  const ancestorList = collectAncestors(targetVersion, lineage);
  const ancestorVersions = new Set(ancestorList);
  const ancestorDepths = new Map(ancestorList.map((version, index) => [version, index + 1]));
  const baselineVersion = lineage.edges.find((edge) => edge.target === targetVersion)?.baseline || null;

  const relevantDocuments = discovery.documents.filter((document) => {
    if (document.topic === 'unified') {
      return false;
    }

    if (!document.version) {
      return true;
    }

    return document.version === targetVersion || ancestorVersions.has(document.version);
  });

  const claims = [];
  for (const document of relevantDocuments) {
    if (document.ext === '.md' || document.ext === '.mdx' || document.ext === '.txt') {
      claims.push(...extractClaimsFromMarkdown(document, document.__content, targetVersion, ancestorDepths));
    } else {
      claims.push(...extractClaimsFromCodeArtifact(document, targetVersion, ancestorDepths));
    }
  }

  const { winners, sources, conflicts } = buildConflictsAndSources(claims);
  const summary = {
    generated_at: new Date().toISOString(),
    target_version: targetVersion,
    baseline_version: baselineVersion,
    declared_latest: selected.declaredLatest,
    reliable_latest: selected.reliableLatest,
    selected_mode: options.mode || DEFAULTS.mode,
    selected_target: targetVersion,
    completeness_by_version: completeness,
    candidate_claim_count: claims.length,
    resolved_slot_count: Object.keys(winners).length,
    unresolved_conflict_count: conflicts.filter((conflict) => conflict.status === 'unresolved').length,
    conflict_count: conflicts.length
  };

  const outputDir = path.join(
    resolveOutputRoot(path.resolve(options.repoRoot), options.outputRoot || DEFAULTS.outputRoot),
    targetVersion
  );
  await ensureDir(outputDir);

  const publicLineage = {
    generated_at: new Date().toISOString(),
    target_version: targetVersion,
    baseline_version: baselineVersion,
    lineage,
    declared_latest: selected.declaredLatest,
    reliable_latest: selected.reliableLatest
  };

  await writeJson(
    path.join(outputDir, 'manifest.json'),
    {
      generated_at: new Date().toISOString(),
      repo: discovery.repo,
      target_version: targetVersion,
      baseline_version: baselineVersion,
      documents: relevantDocuments.map(({ __content, ...document }) => document)
    }
  );
  await writeJson(path.join(outputDir, 'summary.json'), summary);
  await writeJson(
    path.join(outputDir, 'sources.json'),
    {
      generated_at: new Date().toISOString(),
      target_version: targetVersion,
      baseline_version: baselineVersion,
      slots: sources
    }
  );
  await writeJson(
    path.join(outputDir, 'conflicts.json'),
    {
      generated_at: new Date().toISOString(),
      target_version: targetVersion,
      baseline_version: baselineVersion,
      conflicts
    }
  );
  await writeJson(path.join(outputDir, 'lineage.json'), publicLineage);
  await fs.writeFile(
    path.join(outputDir, 'unified-view.md'),
    buildUnifiedView({
      targetVersion,
      baselineVersion,
      declaredLatest: selected.declaredLatest,
      reliableLatest: selected.reliableLatest,
      completeness,
      selectedMode: options.mode || DEFAULTS.mode,
      winners,
      conflicts,
      lineage,
      sources
    }),
    'utf8'
  );

  return {
    targetVersion,
    outputDir,
    summary,
    winners,
    conflicts
  };
}

function parseArgs(argv) {
  const options = { ...DEFAULTS };
  const positionals = [];

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!argument.startsWith('--')) {
      positionals.push(argument);
      continue;
    }

    const [rawKey, inlineValue] = argument.split('=');
    const key = rawKey.replace(/^--/, '');
    const value = inlineValue ?? argv[index + 1];

    if (inlineValue == null) {
      index += 1;
    }

    options[key.replace(/-([a-z])/g, (_, char) => char.toUpperCase())] = value;
  }

  if (positionals.length === 0) {
    throw new Error(usage());
  }

  if (!options.repoRoot) {
    throw new Error(`Missing --repo-root\n\n${usage()}`);
  }

  return {
    command: positionals[0],
    options
  };
}

function usage() {
  return [
    'Usage:',
    '  node skills/version-doc-unifier/scripts/unify_version_docs.mjs discover --repo-root /path/to/repo [--output-root docs/unified]',
    '  node skills/version-doc-unifier/scripts/unify_version_docs.mjs build --repo-root /path/to/repo [--target-version v0.2.3] [--mode reliable_latest|declared_latest]'
  ].join('\n');
}

async function runCli() {
  const { command, options } = parseArgs(process.argv.slice(2));

  if (command === 'discover') {
    const discovery = await discoverDocuments(options);
    await writeDiscoveryManifest(discovery, options);
    const payload = {
      output: path.join(
        resolveOutputRoot(path.resolve(options.repoRoot), options.outputRoot || DEFAULTS.outputRoot),
        'discovery-manifest.json'
      ),
      versions: discovery.versions,
      document_count: discovery.documents.length
    };
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return;
  }

  if (command === 'build') {
    const result = await buildPack(options);
    process.stdout.write(
      `${JSON.stringify(
        {
          output: result.outputDir,
          target_version: result.targetVersion,
          summary: result.summary
        },
        null,
        2
      )}\n`
    );
    return;
  }

  throw new Error(`Unknown command: ${command}\n\n${usage()}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}

export {
  buildCompleteness,
  buildPack,
  chooseTargetVersion,
  detectVersion,
  discoverDocuments,
  parseLineage
};
