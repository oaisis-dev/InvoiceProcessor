# Execution Playbook (Invoice Intelligence)

This playbook is the delivery operating model for the Invoice Intelligence repo. It complements the existing `agent-workflow-runbook.md` with concrete rules for contracts, tests, and database baselines.

## 1. Definition of Ready (DoR)

An issue is ready only if it includes:
- Problem/context statement
- Scope boundaries and non-goals
- Concrete implementation steps
- Explicit success criteria
- Exact required test commands
- Exact docs/files to update
- No unresolved blockers

## 2. Definition of Done (DoD)

An issue is done only when:
- Code implemented and linked to the issue
- Required tests passed with exact commands logged
- Required docs updated
- PR created and reviewed
- Verifier pass completed (different actor than implementer)
- Evidence comment posted (what changed, tests, docs, risks)
- Human reviewer moves issue to Done

## 3. Required QA Gates

**Backend (run in `backend/`):**
- `ruff check .`
- `mypy --ignore-missing-imports services/ api/ db/`
- `python -m pytest tests/ -v --tb=short`

**Frontend (run in `frontend/`):**
- `npm test`
- `npm run lint`
- `npx tsc --noEmit`

## 4. API Contract Rules

- Canonical base path is **`/api/v1`**.
- Legacy **`/api`** paths remain temporarily as aliases for one release and must be marked deprecated.
- Frontend and tests should reference `/api/v1` only.
- OpenAPI should reflect `/api/v1` as the canonical contract.

## 5. Deterministic Tests (No Live APIs)

- Unit tests must not call external services (Gemini, Vision OCR, or any SaaS APIs).
- Stub or mock at the module boundary.
- Tests should pass without external credentials or network access.

## 6. Supabase Schema Baseline

- Canonical baseline SQL lives at:
  - `backend/db/migrations/0001_mvp_baseline.up.sql`
  - `backend/db/migrations/0001_mvp_baseline.down.sql`
- This baseline is **full-fidelity**: tables, constraints, indexes, triggers, RLS policies, and helper functions.
- Do not edit the baseline. Add new migrations for changes.
- Use Supabase MCP to verify or reconcile current schema before new migrations.

## 7. Evidence Comment Template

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

## 8. Reference Runbook

For full agent workflow protocol, see:
- `docs/agent-workflow-runbook.md`
