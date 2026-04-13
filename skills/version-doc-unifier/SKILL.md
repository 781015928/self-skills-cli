---
name: version-doc-unifier
description: Build a version-centric unified document view from split design/ and docs/ trees. Use when a repo stores the version spine in design/ or docs/versions+docs/prd, stores topical deltas under docs/*/<version>/, and needs one AI-readable current-version context pack with provenance, conflicts, and lineage instead of raw concatenation.
---

# Version Doc Unifier

Use this skill when a project's documentation is split across:

- `design/` as the version evolution spine
- `docs/` as topic-specific deltas and execution records

The output is a `Version Context Pack`, not a stitched full-text dump.

## Workflow

1. Resolve the repository root plus `design/`, `docs/`, and output roots.
2. Run `scripts/unify_version_docs.mjs discover` to build a document manifest.
3. Choose the target version:
   - explicit `--target-version` if the user names one
   - otherwise prefer `reliable_latest`
   - use `declared_latest` only when the user explicitly wants the newest partial version
4. Run `scripts/unify_version_docs.mjs build` to emit:
   - `unified-view.md`
   - `sources.json`
   - `conflicts.json`
   - `lineage.json`
   - `summary.json`
5. Report the selected version, completeness, unresolved conflicts, and where the pack was written.

## Model

- Treat the version spine as the semantic skeleton.
- Treat topic docs as deltas that fill specific slots.
- Merge into a stable slot schema such as goal, changed scope, preserved behavior, backend delta, tasks, release, and checks.
- Prefer inherited effective state over empty sections when the current version is partial.

If `design/<version>/` contains only prototype code or assets instead of semantic Markdown, use it as supplemental design evidence and fall back to:

- `docs/versions/<version>/version-brief.md`
- `docs/versions/<version>/version-charter.md`
- `docs/prd/<version>/*.md`

for the semantic spine.

## Guardrails

- Do not concatenate every file.
- Do not mix generated output back into discovery.
- Distinguish document role from document origin:
  - role: primary, supplemental, execution, historical
  - origin: target, ancestor, global
- Keep conflicts explicit. If equal-priority sources disagree, emit an unresolved conflict instead of silently merging.
- Emit both:
  - current effective state
  - delta from baseline

## Commands

Discovery:

```bash
node skills/version-doc-unifier/scripts/unify_version_docs.mjs discover \
  --repo-root /path/to/repo \
  --output-root docs/unified
```

Build a specific version:

```bash
node skills/version-doc-unifier/scripts/unify_version_docs.mjs build \
  --repo-root /path/to/repo \
  --target-version v0.2.3 \
  --output-root docs/unified
```

Build the most reliable current pack:

```bash
node skills/version-doc-unifier/scripts/unify_version_docs.mjs build \
  --repo-root /path/to/repo \
  --mode reliable_latest \
  --output-root docs/unified
```

## References

- Read `references/slot-schema.md` when you need to extend or tune merge slots.
- Read `references/output-contract.md` when another agent or tool will consume the generated artifacts.
