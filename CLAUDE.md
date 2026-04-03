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

- **Backend API** (`backend/api/`): FastAPI service (Cloud Run) — org-level config, normalization, recommendations, notifications, admin panel.
- **Invoice Processor** (`backend/worker-invoice-processor/`): FastAPI service (Cloud Run) triggered by Pub/Sub. One message per invoice. Pipeline: rotate PDF → OCR (Vision) → extract (Gemini) → duplicate check → validate → classify → normalize (account mapping via org_categories); results stored in Supabase.
- **Email Intake** (`backend/worker-email-intake/`): Cloud Run Job (cron) that polls email accounts (OAuth or legacy IMAP), extracts PDF attachments, uploads to GCS, inserts DB rows, and publishes Pub/Sub messages to trigger processing.
- **Dispatcher** (`backend/dispatcher/`): Notification dispatch service — renders and delivers in-app + email notifications for activity events.
- **MCP Server** (`backend/mcp-server/`): MCP server for AI tool integration.
- **Shared** (`backend/shared/`): Shared Python library (normalization, repositories, notifications, mailer).
- **Frontend Client** (`frontend/client/`): Next.js App Router UI with dashboard, upload modal, all invoices, review view, settings, notifications. Upload flow: frontend → GCS + Supabase + Pub/Sub → workers process.
- **Frontend Admin** (`frontend/admin/`): Admin dashboard for platform management.

Key invoice processor files:
- `backend/worker-invoice-processor/src/main.py`: FastAPI entry point; POST /process (Pub/Sub push), GET /health.
- `backend/worker-invoice-processor/src/pipeline/orchestrator.py`: pipeline orchestration.
- `backend/worker-invoice-processor/src/pipeline/steps/*.py`: rotate_pdf, ocr, extract, duplicate_check, validate, classify.
- `backend/worker-invoice-processor/src/adapters/google_vision_ocr.py`, `backend/worker-invoice-processor/src/adapters/gemini_llm.py`: OCR + LLM.
- `backend/worker-invoice-processor/src/adapters/gcs_storage.py`: GCS file storage.
- `backend/worker-invoice-processor/src/repositories/*.py`: Supabase persistence (invoice, line_item, processing_job).

Key email intake files:
- `backend/worker-email-intake/src/main.py`: entry point — multi-account orchestration + legacy IMAP fallback.
- `backend/worker-email-intake/src/email_discovery.py`: subject keyword matching and sender normalization.
- `backend/worker-email-intake/src/email_provider_strategy.py`: provider registry (Gmail, Microsoft, legacy IMAP).
- `backend/worker-email-intake/src/adapters/gmail_api.py`, `backend/worker-email-intake/src/adapters/microsoft_graph.py`, `backend/worker-email-intake/src/adapters/imap_email.py`: email client adapters.

Key frontend folders:
- `frontend/client/src/app/`: App Router pages.
- `frontend/client/src/app/api/`: Next.js API routes (invoices, settings, data-model, webhooks).
- `frontend/client/src/components/`: shared UI, shadcn/ui components.

Database:
- `backend/db/migrations/`: SQL migrations for Supabase (run in order; see `backend/db/README.md`).

## MVP Scope (v1)

In scope:
- Dashboard, All Invoices, Upload Modal, Notifications, General Settings, Data Model (categories, fields, mappings), Auth (Clerk/WorkOS).

Deferred:
- Email Inbox UI, R365/InfoSync OAuth UI, advanced admin features.

## Invoice Status Flow

States:
- Uploaded -> Queued -> Processing -> Ready for Review -> Approved -> Pushed to Excel
- Failed / Needs Manual Review (branch)

Use these statuses consistently across API, UI, and DB fields.

## Commands (Reference)

**Pre-commit (all codebases):**
- Full: `bash scripts/verify-all.sh` (lint + types + tests + build for frontend, admin, workers)
- Quick: `bash scripts/verify-all.sh --quick` (skips frontend build — faster, still catches real issues)

Invoice Processor; **working directory: `backend/worker-invoice-processor/`**:
- Lint: `ruff check src/ tests/`
- Type check: `mypy src/`
- Tests: `python -m pytest tests/ -v --tb=short`

Email Intake; **working directory: `backend/worker-email-intake/`**:
- Lint: `ruff check src/ tests/`
- Type check: `mypy src/`
- Tests: `python -m pytest tests/ -v --tb=short`

Frontend Client; **working directory: `frontend/client/`**:
- Package manager: **Bun** — install deps with `bun install`
- Dev: `npm run dev`
- Lint: `npm run lint`
- Type check: `npx tsc --noEmit`
- Tests: `npx vitest run`
- Build: `npm run build`

OCR Service; **working directory: `apps/ocr-service/`**:
- Setup: `python3.12 -m venv venv && source venv/bin/activate && pip install -e "."`
- Run: `python3.12 -m uvicorn src.main:app --reload --port 8081`
- Lint: `ruff check src/ tests/`
- Type check: `mypy src/`
- Tests: `python -m pytest tests/ -v --tb=short`

Admin; **working directory: `frontend/admin/`**:
- Package manager: **Bun** — install deps with `bun install`
- Lint: `npm run lint`
- Type check: `npx tsc --noEmit`

## Style and Conventions

Python (backend/worker-invoice-processor, backend/worker-email-intake):
- Ruff: line length 100, select E/F/I/W/UP.
- mypy: `ignore_missing_imports = true`.
- Tests live in `backend/worker-invoice-processor/tests/` and `backend/worker-email-intake/tests/` and follow pytest naming.
- Prefer explicit, module-qualified imports where it prevents namespace confusion.
- Use `logging` for non-test output.

TypeScript/React:
- ESLint uses `eslint-config-next` (core-web-vitals + typescript).
- TypeScript strict = true, moduleResolution = bundler.
- Path alias `@/*` maps to `src/*`.
- shadcn/ui config: style `new-york`, base color `neutral`, CSS variables enabled.

## API Endpoints

**Invoice Processor (FastAPI on Cloud Run)**:
- `POST /process`: Pub/Sub push (one invoice per request); used by frontend upload flow and email intake.
- `GET /health`: health check for Cloud Run.

**Frontend (Next.js API routes)** — see `frontend/client/src/app/api/`:
- Invoices: upload, get/update by id, approve, export, retry, pdf, duplicate check/resolve.
- Data Model: categories, fields, mappings, category-rules (CRUD via backend-api proxy).
- Settings: get/update.
- Webhooks: Clerk.

Follow FastAPI patterns in workers; validate inputs and raise `HTTPException` for bad requests.

## Data and Storage

- **Supabase (PostgreSQL)** for invoice metadata, line items, processing jobs, org config (categories, fields, mappings, normalization settings), email ingestions. Migrations in `backend/db/migrations/`; apply in order (see `backend/db/README.md`).
- **GCS** for stored PDFs (upload and email intake).
- Do not change persistence layer without explicit request; align with existing code.

## Guardrails

- Keep scope aligned with `docs/PRD.md` and existing sprint status.
- Avoid changing public API shapes unless required.
- Avoid adding new tooling or linters without updating CI.
- Do not commit `.env` or credential files.

## Common Pitfalls

- Keep function call signatures and call sites in sync.
- Avoid unqualified function calls that depend on namespace leaks.
- Add type hints/docstrings when return types are easy to misunderstand.
- Run the pipeline (or relevant tests) after changes to orchestrator or steps.

## When You Add Tests

- Use pytest under `backend/worker-invoice-processor/tests/` or `backend/worker-email-intake/tests/`.
- Keep tests aligned with real import paths and actual code.

## If You Need Product Detail

Use `docs/PRD.md` for:
- User journeys, screens, scope.
- Status definitions and error handling behavior.
- Roadmap decisions and deferred features.
