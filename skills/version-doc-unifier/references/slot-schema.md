# Slot Schema

The merger works on slots, not whole files.

Core slots:

- `identity.baseline`
- `identity.target`
- `goal`
- `scope.changed`
- `scope.preserved`
- `scope.non_goals`
- `design.layout`
- `design.interaction`
- `design.artifacts`
- `backend.api`
- `backend.data`
- `execution.tasks`
- `execution.handoff`
- `execution.release`
- `verification.checks`
- `risks`
- `open_gaps`

Topic defaults:

- `docs/versions/*` and `docs/prd/*` feed the semantic spine.
- `design/*` feeds design-specific slots and version artifacts.
- `docs/backend/*` feeds backend slots.
- `docs/tasks/*`, `docs/handoffs/*`, `docs/release/*`, `docs/checks/*` feed execution and verification slots.
- `docs/whitepaper/*` is historical context unless explicitly promoted by the caller.

Priority model:

1. target-version primary docs
2. target-version topic authority docs
3. target-version execution docs
4. ancestor-version docs
5. global versionless docs

When two distinct texts tie on score for the same slot, keep the slot unresolved in `conflicts.json`.
