# Output Contract

Default output root: `docs/unified/`

Artifacts:

- `discovery-manifest.json`
  - complete discovered document index
  - excludes the output root by default
- `<version>/manifest.json`
  - discovered docs relevant to the built pack
- `<version>/summary.json`
  - selected target, declared latest, reliable latest, completeness, conflict counts
- `<version>/sources.json`
  - winner and candidate sources for each slot
- `<version>/conflicts.json`
  - resolved and unresolved slot conflicts
- `<version>/lineage.json`
  - version edges and selection metadata
- `<version>/unified-view.md`
  - AI-readable context pack

`unified-view.md` should stay stable enough for downstream AI reads:

- frontmatter with version metadata
- fixed section order
- explicit conflict and gap section
- provenance summary
- version lineage summary
