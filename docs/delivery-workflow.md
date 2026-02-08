# Delivery Workflow (Invoice Intelligence)

This is the canonical operating workflow for autonomous agent delivery in this repository.

## Objective
Enable agents to execute issues end-to-end with predictable quality and explicit Linear state updates.

## Linear-First Contract (Required)
Every automation or agent run must do all three:
1. Pull scope from Linear (`Invoice Intelligence` project issues).
2. Execute work against that scope only.
3. Write status + evidence back to Linear before ending.

If any of the three are missing, the run is incomplete.

## State Model
- `Todo`: ready and unclaimed.
- `Agent In Progress`: claimed and actively implemented.
- `Agent Verify`: implementation complete; independent verification required.
- `Human Review`: verifier passed, awaiting human decision.
- `Done`: human-approved completion only.

## Required Labels
- Workflow: `agent:ready`, `agent:verify`, `tdd`, `docs-required`
- Track: `track:backend`, `track:frontend`, `track:platform`
- Phase: `phase:foundation`, `phase:backend`, `phase:frontend`, `phase:edge`, `phase:release`

## Definition of Ready (DoR)
An issue can be pulled only when all are present:
1. Clear context and scope boundaries.
2. Measurable acceptance criteria.
3. Explicit implementation steps.
4. Exact test commands to run.
5. Explicit docs/files to update.
6. No unresolved blockers.

## Definition of Done (DoD)
An issue is complete only when:
1. Acceptance criteria are satisfied.
2. Required tests are run and posted with pass/fail results.
3. Required docs are updated.
4. Independent verification completes (`agent:verify` lane).
5. A human reviewer moves issue to `Done`.

## Required Evidence Comment Template
```md
## Execution Evidence
### What Changed
- ...

### Tests Run
- `<command>` -> PASS/FAIL
- `<command>` -> PASS/FAIL

### Docs Updated
- `<path>`
- `<path>`

### Acceptance Criteria Check
- [x] Criterion 1
- [x] Criterion 2
- [x] Criterion 3

### Risks / Follow-ups
- ...
```

## Automation Prompt Requirements
Automation prompts must explicitly specify:
1. Which Linear project/team/issues to query.
2. Which states/labels to read.
3. Which state/label/comment updates to write back.
4. Exact output format (issue IDs, blockers, pass/fail evidence).

Avoid generic phrases like "dispatch tasks" without read/write instructions.
