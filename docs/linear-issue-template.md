# Linear Issue Template (Agent-Executable)

Use this structure for every implementation issue.

## Title
`<verb> <scope> <outcome>`

Example: `Implement upload pipeline entrypoint with queued status transitions`

## 1) Context / Problem
- What is broken/missing?
- Why does it matter now?
- Link relevant PRD section(s).

## 2) Scope
- In scope:
  - ...
- Out of scope:
  - ...

## 3) Implementation Steps
1. ...
2. ...
3. ...
4. ...

## 4) Success Criteria (Acceptance)
- [ ] Criterion 1 (observable behavior)
- [ ] Criterion 2 (observable behavior)
- [ ] Criterion 3 (observable behavior)

Hard rule: if criteria are not measurable/observable, issue is not `agent:ready`.

## 5) TDD Plan
1. Add/adjust failing tests for expected behavior.
2. Implement minimal changes to pass tests.
3. Refactor safely.
4. Run full quality gates.

## 6) Required Tests
### Backend (if touched)
- `ruff check .`
- `mypy --ignore-missing-imports services/ api/ db/`
- `python -m pytest tests/ -v --tb=short`

### Frontend (if touched)
- `bun run test`
- `bun run lint`
- `bunx tsc --noEmit`
- `bun run build` (CI/networked env)

### Issue-specific tests
- `...`
- `...`

## 7) Documentation Updates (Required)
- [ ] `/docs/PRD.md` status/decision updates (if behavior changed)
- [ ] Add/update focused technical doc(s)
- [ ] Update developer runbook/readme if commands or flows changed

## 8) Risks / Rollback
- Risks:
  - ...
- Rollback plan:
  - ...

## 9) Dependencies
- Blocked by:
  - ...
- Blocks:
  - ...

## 10) Agent Execution Notes
- Recommended labels: `agent:ready`, `tdd`, `docs-required`, `track:*`, `phase:*`
- Target state flow: `Todo -> In Progress -> In Review -> Done`
- On PR open, add `agent:verify` label and post test evidence comment.

## 11) Required DoD Evidence Comment (paste into Linear)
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

## 12) Quality Guardrails
- Different actor must verify before human review/merge.
- Agent scope is limited to this issue's acceptance criteria.
- If required fields are missing, remove `agent:ready` and move back to backlog.
