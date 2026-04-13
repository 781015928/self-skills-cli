import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const scriptPath = '/Users/mac/code/self-skills/skills/version-doc-unifier/scripts/unify_version_docs.mjs';

async function writeFile(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, 'utf8');
}

async function createFixture() {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'version-doc-unifier-'));
  const repoRoot = path.join(tempRoot, 'repo');
  await fs.mkdir(repoRoot, { recursive: true });

  await writeFile(
    path.join(repoRoot, 'design', 'README.md'),
    `# Prototype Notes

## Primary Layout

- left rail
- timeline

## Interaction Rules

- thread stays visible
`
  );

  await writeFile(
    path.join(repoRoot, 'docs', 'versions', 'v0.2.0', 'version-brief.md'),
    `# App v0.2.0 Version Brief

## Baseline Version

- \`v0.1.0\`

## Target Version

- \`v0.2.0\`

## Version Goal

Baseline release.
`
  );

  await writeFile(
    path.join(repoRoot, 'docs', 'versions', 'v0.2.1', 'version-brief.md'),
    `# App v0.2.1 Version Brief

## Baseline Version

- \`v0.2.0\`

## Target Version

- \`v0.2.1\`

## Version Goal

Make the app feel faster and clearer.

## Increment Summary

- add slash command menu
- split thread fetch from bootstrap
`
  );

  await writeFile(
    path.join(repoRoot, 'docs', 'versions', 'v0.2.1', 'version-charter.md'),
    `# App v0.2.1 Charter

## What Changes

- markdown rendering
- better thread navigation

## What Stays The Same

- backend bridge
`
  );

  await writeFile(
    path.join(repoRoot, 'docs', 'prd', 'v0.2.1', 'delta-prd.md'),
    `# App v0.2.1 Delta PRD

## Changed Capabilities

- slash trigger opens skill picker

## Preserved Behavior

- login gate
`
  );

  await writeFile(
    path.join(repoRoot, 'docs', 'backend', 'v0.2.1', 'api-delta.md'),
    `# App v0.2.1 API Delta

## Added

- GET /api/files/download
`
  );

  await writeFile(
    path.join(repoRoot, 'docs', 'tasks', 'v0.2.1', 'task-list.md'),
    `# App v0.2.1 Task List

| id | summary | status |
| --- | --- | --- |
| T1 | slash menu | done |
`
  );

  await writeFile(
    path.join(repoRoot, 'docs', 'release', 'v0.2.1', 'release-plan.md'),
    `# App v0.2.1 Release Plan

## Version Scope Summary

- slash menu

## Deployment Steps

1. start backend

## Rollback Plan

1. revert frontend

## Smoke-Test Checklist

- slash menu opens
`
  );

  await writeFile(
    path.join(repoRoot, 'docs', 'checks', 'v0.2.1', 'release', 'pass-1.md'),
    `# Release Pass 1
- review goal: release readiness
- pass verdict: pass
- findings: no blocking issues
- required fixes: none
`
  );

  await writeFile(
    path.join(repoRoot, 'docs', 'release', 'v0.2.2', 'release-plan.md'),
    `# App v0.2.2 Release Plan

## Version Scope Summary

- future work only
`
  );

  return repoRoot;
}

test('version-doc-unifier builds reliable latest pack and excludes generated output from discovery', async () => {
  const repoRoot = await createFixture();

  await execFileAsync('node', [
    scriptPath,
    'build',
    '--repo-root',
    repoRoot,
    '--mode',
    'reliable_latest',
    '--output-root',
    'docs/unified'
  ]);

  const summaryPath = path.join(repoRoot, 'docs', 'unified', 'v0.2.1', 'summary.json');
  const manifestPath = path.join(repoRoot, 'docs', 'unified', 'discovery-manifest.json');
  const unifiedViewPath = path.join(repoRoot, 'docs', 'unified', 'v0.2.1', 'unified-view.md');

  const summary = JSON.parse(await fs.readFile(summaryPath, 'utf8'));
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  const unifiedView = await fs.readFile(unifiedViewPath, 'utf8');

  assert.equal(summary.target_version, 'v0.2.1');
  assert.equal(summary.declared_latest, 'v0.2.2');
  assert.equal(summary.reliable_latest, 'v0.2.1');
  assert.match(unifiedView, /Version Context Pack: v0\.2\.1/);
  assert.equal(
    manifest.documents.some((document) => document.path.startsWith('docs/unified/')),
    false
  );

  await execFileAsync('node', [
    scriptPath,
    'build',
    '--repo-root',
    repoRoot,
    '--mode',
    'reliable_latest',
    '--output-root',
    'docs/unified'
  ]);

  const secondManifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  assert.equal(
    secondManifest.documents.some((document) => document.path.startsWith('docs/unified/')),
    false
  );
});
