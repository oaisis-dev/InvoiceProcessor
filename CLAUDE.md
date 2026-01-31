# CLAUDE.md

This document provides repository-specific guidance for coding agents. Follow the PRD and existing conventions. Keep edits small, consistent, and testable.

## Product Context

**Invoice Intelligence** is an AI-powered invoice processing platform for restaurant operators.

Primary outcomes:
- Ingest PDF invoices (web upload or email polling).
- OCR and LLM extraction to structured metadata + line items.
- Human review, corrections, and approval.
- Export to Excel or push to cloud sheets.

Reference: `docs/PRD.md`.

## Architecture Summary

- Backend: FastAPI app that starts a scheduler. Pipeline runs every 5 minutes.
- Pipeline stages: mail -> file handling -> OCR (Vision) -> LLM extraction (Gemini) -> validation -> classification -> account mapping -> Excel output -> DB storage -> optional API send.
- Frontend: Next.js App Router UI with dashboard, upload modal, all invoices, review view, settings, processing history.

Key backend files:
- `backend/app.py`: FastAPI entry point and scheduler start.
- `backend/scheduler/jobs.py`: pipeline orchestration.
- `backend/services/processor.py`: per-invoice processing.
- `backend/AI_Processing/gv.py`, `backend/AI_Processing/gemini.py`: OCR + LLM.
- `backend/File_Handling/file_handling.py`: Excel output.
- `backend/db/*.py`: persistence.

Key frontend folders:
- `frontend/src/app/`: App Router pages.
- `frontend/src/components/`: shared UI, shadcn/ui components.

## MVP Scope (v1)

In scope:
- Dashboard, All Invoices, Upload Modal, Processing History, General Settings, Vendor Rules, Auth (Clerk/WorkOS).

Deferred:
- Email Inbox UI, R365/InfoSync OAuth UI, advanced admin features.

## Invoice Status Flow

States:
- Uploaded -> Queued -> Processing -> Ready for Review -> Approved -> Pushed to Excel
- Failed / Needs Manual Review (branch)

Use these statuses consistently across API, UI, and DB fields.

## Commands (Reference)

Backend (from `backend/pyproject.toml` and CI):
- Lint: `ruff check .`
- Type check: `mypy --ignore-missing-imports services/ api/ db/`
- Tests: `python -m pytest tests/ -v --tb=short`

Frontend (from `frontend/package.json` and CI):
- Dev: `npm run dev`
- Lint: `npm run lint`
- Type check: `npx tsc --noEmit`
- Build: `npm run build`

## Style and Conventions

Python:
- Ruff configured for E/F/I/W, line length 120, E501 ignored.
- mypy ignore_missing_imports = true.
- Tests live in `backend/tests/` and follow pytest naming.
- Prefer explicit, module-qualified imports where it prevents namespace confusion.
- Use `logging` for non-test output.

TypeScript/React:
- ESLint uses `eslint-config-next` (core-web-vitals + typescript).
- TypeScript strict = true, moduleResolution = bundler.
- Path alias `@/*` maps to `src/*`.
- shadcn/ui config: style `new-york`, base color `neutral`, CSS variables enabled.

## API Endpoints (Backend)

Existing endpoints (see `backend/api/routes/`):
- `POST /api/invoices/upload`
- `GET /api/invoices`
- `GET /api/invoices/{id}`
- `PUT /api/invoices/{id}`
- `POST /api/invoices/{id}/approve`
- `POST /api/invoices/{id}/export`
- `GET /api/invoices/{id}/status`
- `GET /api/dashboard/stats`
- `GET /api/processing-history`
- `GET /api/health`

Follow FastAPI patterns: validate inputs and raise `HTTPException` for bad requests.

## Data and Storage

- Current backend storage uses MongoDB collections for invoice metadata and line items.
- PRD target architecture specifies PostgreSQL (JSONB) for future work.
- Do not change persistence layer without explicit request; align with existing code.

## Guardrails

- Keep scope aligned with `docs/PRD.md` and existing sprint status.
- Avoid changing public API shapes unless required.
- Avoid adding new tooling or linters without updating CI.
- Do not commit `.env` or credential files.

## Common Pitfalls (from `docs/FOR_YAW.md`)

- Keep function call signatures and call sites in sync.
- Avoid unqualified function calls that depend on namespace leaks.
- Add type hints/docstrings when return types are easy to misunderstand.
- Run the main pipeline flow after changes to processor or scheduler.

## When You Add Tests

- Use pytest under `backend/tests/`.
- Keep tests aligned with real import paths and actual code.

## If You Need Product Detail

Use `docs/PRD.md` for:
- User journeys, screens, scope.
- Status definitions and error handling behavior.
- Roadmap decisions and deferred features.
