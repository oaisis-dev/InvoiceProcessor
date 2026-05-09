# Issue Template (Agent-Executable)

Use this template for all implementation issues intended for autonomous execution.

## 1) Context / Problem
- What is broken or missing?
- Why now?
- PRD reference(s):

## 2) Scope
- In scope:
  - ...
- Out of scope:
  - ...

## 3) Implementation Steps
1. ...
2. ...
3. ...

## 4) Success Criteria (Observable)
- [ ] Criterion 1
- [ ] Criterion 2
- [ ] Criterion 3

If criteria are not measurable, do not label `agent:ready`.

## 5) TDD Plan
1. Add/adjust failing tests.
2. Implement minimum changes to pass.
3. Refactor safely.
4. Run full required quality gates.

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

### Issue-Specific
- `...`

## 7) Required Documentation Updates
- [ ] `/docs/PRD.md` (if behavior/scope changed)
- [ ] Focused technical docs updated
- [ ] Runbook/README updates if commands/workflow changed

## 8) Dependencies
- Blocked by:
  - ...
- Blocks:
  - ...

## 9) Automation/Execution Contract
Agents and automations must:
1. Read this issue from Linear before execution.
2. Move to `Agent In Progress` when claimed.
3. Post execution evidence comment.
4. Add `agent:verify` and move to `Agent Verify`.
5. Verifier moves to `Human Review` on pass.

## 10) Required Evidence Comment
```md
## Execution Evidence
### What Changed
- ...

### Tests Run
- `<command>` -> PASS/FAIL

### Docs Updated
- `<path>`

### Acceptance Criteria Check
- [x] Criterion 1
- [x] Criterion 2
- [x] Criterion 3

### Risks / Follow-ups
- ...
```
