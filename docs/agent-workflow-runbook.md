# Agent Workflow Runbook (Invoice Intelligence)

## Goal
Enable autonomous agents to pull backlog issues and deliver production-ready work safely while humans are offline.

## Core Rules
1. Agents may only pull issues labeled `agent:ready`.
2. One agent may work on one issue at a time.
3. No implementation starts without tests defined first (TDD).
4. Every issue must include required docs updates.
5. No merge if required quality gates fail.
6. Agents may not move issues to `Done`; only human reviewers may do that.
7. Agent scope is limited to one issue's stated acceptance criteria (no opportunistic refactors).

## Board Model
- `Backlog`: Not ready; missing context or blocked.
- `Todo`: Ready to be claimed.
- `Agent In Progress`: Claimed by one agent.
- `Agent Verify`: Awaiting independent verifier pass.
- `Human Review`: Verifier passed; awaiting human decision.
- `Done`: Accepted and moved by a human reviewer.

## Labels
- Workflow: `agent:ready`, `agent:verify`, `docs-required`, `tdd`
- Track: `track:backend`, `track:frontend`, `track:platform`
- Phase: `phase:foundation`, `phase:backend`, `phase:frontend`, `phase:edge`, `phase:release`

## Definition of Ready (DoR)
Issue must include:
1. Problem/context statement.
2. Scope boundaries and non-goals.
3. Concrete implementation steps.
4. Explicit success criteria.
5. Exact required test commands.
6. Exact docs/files to update.
7. No unresolved blockers.

## Definition of Done (DoD)
Issue is done only when:
1. Code implemented and linked to issue.
2. Required tests passed and exact command outputs posted in issue comment.
3. Required docs updated.
4. PR created and reviewed.
5. Verifier (different actor than implementer) confirms acceptance criteria and regression risk.
6. Evidence comment includes: what changed, tests run, docs updated, risks/follow-ups.
7. Human reviewer moves issue to `Done`.

## Agent Pull Protocol
1. Filter Linear by:
   - Project: `Invoice Intelligence`
   - State: `Todo`
   - Label: `agent:ready`
   - No blockers
2. Claim issue:
   - Move to `Agent In Progress`
   - Assign self
   - Post claim comment with:
     - approach summary
     - test plan
     - expected docs updates
3. If issue is missing acceptance criteria, explicit test commands, or required docs updates:
   - remove `agent:ready`
   - move to `Backlog`
   - add blocker comment with exact missing fields
4. Create branch: `codex/oai-<id>-<slug>`
5. Execute TDD loop:
   - write/adjust failing tests
   - implement minimal fix/feature
   - run required tests
   - refactor
6. Open PR and move issue to `Agent Verify`
7. Add `agent:verify` label
8. Post evidence comment (template below):
   - tests run + outputs
   - files/docs updated
   - known risks/follow-ups

### Evidence Comment Template (Required)
```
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

## Verifier Protocol
1. Pull issues labeled `agent:verify` in `Agent Verify`.
2. Re-run required commands.
3. Verify acceptance criteria and docs updates.
4. If pass:
   - approve PR
   - remove `agent:verify`
   - move issue to `Human Review`
5. If fail:
   - move issue back to `Agent In Progress`
   - add exact remediation checklist

## Required Quality Gates

### Workers
- `ruff check src/ tests/`
- `mypy src/`
- `python3 -m pytest tests/ -v --tb=short`

### Frontend
- `bun run test`
- `bun run lint`
- `bunx tsc --noEmit`
- `bun run build` (CI/networked environment)

## Daily Async Cadence
1. Start of day:
   - verify blocked issues
   - refresh `agent:ready` set
2. Midday:
   - verifier sweep of `Agent Verify`
3. End of day:
   - epic summary comment:
     - completed
     - in review
     - blocked
     - next pull candidates

## Blocking Policy
Move issue to `Backlog` and remove `agent:ready` if:
1. Contract/spec ambiguity blocks implementation.
2. External dependency/credential unavailable.
3. Required schema/API decision unresolved.

When blocked, comment with:
1. exact blocker
2. attempted mitigation
3. smallest decision needed to unblock
