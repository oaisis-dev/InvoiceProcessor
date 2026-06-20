# CLAUDE.md

> **Agent orientation note:** `AGENTS.md` in this repo describes an older Python/FastAPI layout that no longer exists. Treat `CLAUDE.md` (this file) as the single authoritative orientation source. Ignore path or command references in `AGENTS.md`.

This document provides repository-specific guidance for coding agents. Follow the PRD and existing conventions. Keep edits small, consistent, and testable.

## Quick Navigation

| I want to… | Go to |
|---|---|
| Understand the product | [Product Context](#product-context) · `docs/PRD.md` |
| Find a file | [Monorepo Layout](#monorepo-layout) · [Key invoice pipeline files](#key-invoice-pipeline-files) |
| Run install / build / tests | [Commands (Reference)](#commands-reference) |
| Run the full pre-commit check | `bash scripts/verify-all.sh --quick` (typecheck + tests; see note below) |
| Add or run tests | [When You Add Tests](#when-you-add-tests) |
| Understand DB schema / migrations | `db/migrations/` · `db/migrations/README.md` |
| Read product decisions / roadmap | `docs/PRD.md` |
| Read tech debt backlog | `docs/tech-debt.md` |
| Understand architecture choices | `docs/plans/` · `docs/EXECUTION_PLAYBOOK.md` |
| Understand the invoice pipeline | `packages/invoice/src/pipeline/orchestrator.ts` · `packages/invoice/src/steps/*.ts` |
| Debug the OCR / extraction layer | `apps/ocr-service/CLAUDE.md` · `apps/ocr-service/src/` |
| Understand API endpoints | [API Endpoints](#api-endpoints) |
| Check style rules | [Style and Conventions](#style-and-conventions) |
| Understand what not to do | [Guardrails](#guardrails) · [Common Pitfalls](#common-pitfalls) |

> **One-command verify:** `bash scripts/verify-all.sh --quick` runs install + typecheck + unit tests for all packages. Known gap: `bun run lint` currently fails on `apps/promo` (Biome not installed); lint the individual app you changed, if it defines a lint script (`bun run lint` from its directory). The OCR service (`apps/ocr-service/`) is a separate Python service — run `python -m pytest tests/ -v --tb=short` inside it separately after activating its venv.

## Product Context

**Invoice Intelligence** is an AI-powered invoice processing platform for restaurant operators.

Primary outcomes:
- Ingest PDF invoices (web upload or email polling).
- OCR and LLM extraction to structured metadata + line items.
- Human review, corrections, and approval.
- Export to Excel or push to cloud sheets.

Reference: `docs/PRD.md`.

## Monorepo Layout

Bun workspaces + Turbo. Root `package.json` declares `workspaces: ["packages/*", "apps/*"]`. Package manager is **Bun 1.3.x**.

- **Backend API** (`apps/api/`): Hono/Bun TypeScript service (Cloud Run, port 3003) — org-level config, normalization, recommendations, notifications, admin panel.
- **Invoice Processor** (`apps/worker-invoice/`): Hono/Bun TypeScript service (Cloud Run, port 8083) triggered by Pub/Sub. One message per invoice. Pipeline implementation lives in `packages/invoice/`. Pipeline steps (in order): rotate-pdf → smart-extract (calls ocr-service) → verify-document → duplicate-check → validate → classify → normalize. Results stored in Supabase.
- **Email Intake** (`apps/worker-email/`): Hono/Bun TypeScript service — polls email accounts (Gmail API, Microsoft Graph, IMAP), extracts PDF attachments, uploads to Supabase Storage, inserts DB rows, publishes Pub/Sub messages to trigger processing.
- **Dispatcher** (`apps/dispatcher/`): Hono/Bun TypeScript notification dispatch service — renders and delivers in-app + email notifications for activity events.
- **OCR Service** (`apps/ocr-service/`): Python 3.12 FastAPI service (the only Python app). Called by Invoice Processor via HTTP. Combines Unstructured (fast local parse), LlamaParse (hi-res/OCR for scans), and Gemini Pro / Flash for structured extraction (JSON schema output, multi-pass with quality scoring). See `apps/ocr-service/CLAUDE.md`.
- **MCP Server** (`apps/mcp-server/`): TypeScript MCP server for AI tool integration.
- **Dashboard** (`apps/dashboard/`): Next.js 16 App Router UI (port 3000). Dashboard, upload modal, all invoices, review view, settings, notifications. Upload flow: frontend → Supabase Storage + Supabase DB + Pub/Sub → workers process.
- **Admin** (`apps/admin/`): Next.js 16 App Router admin dashboard (port 3001) for platform management.
- **Deploy CLI** (`apps/deploy-cli/`): Ink-based TypeScript CLI for deployment tooling.
- **Shared** (`packages/shared/`): TypeScript library — Supabase client, repositories (invoice, line_item, processing_job, org config, format options, normalization settings), auth helpers (JWT/Clerk), zod schemas.
- **Invoice** (`packages/invoice/`): TypeScript pipeline library — `pipeline/orchestrator.ts`, `steps/*.ts`, `adapters/ocr-service-client.ts`, `domain/`, `ports/`. Imported by `apps/worker-invoice`.
- **Notifications** (`packages/notifications/`): TypeScript shared notification rendering/delivery logic.
- **Mailer** (`packages/mailer/`): TypeScript shared email sending utilities (Resend).

### Key invoice pipeline files

- `apps/worker-invoice/src/index.ts`: Hono entry point; `POST /process` (Pub/Sub push handler), `GET /health`.
- `apps/worker-invoice/src/build-pipeline.ts`: wires pipeline steps, assigns progress weights.
- `apps/worker-invoice/src/adapters/pubsub-publisher.ts`, `gcs-storage.ts`, `ocr-service-client.ts`: external I/O adapters.
- `packages/invoice/src/pipeline/orchestrator.ts`: pipeline orchestration — lock acquisition, status transitions, progress tracking, error handling.
- `packages/invoice/src/steps/*.ts`: `rotate-pdf`, `smart-extract`, `verify-document`, `duplicate-check`, `validate`, `classify`, `normalize`.
- `packages/shared/src/repositories/*`: Supabase persistence (invoice, line_item, processing_job, org canonical fields, term mappings, normalization settings, recommendations).

### Key email intake files

- `apps/worker-email/src/index.ts`: entry point.
- `apps/worker-email/src/email-intake-worker.ts`: multi-account orchestration + IMAP fallback.
- `apps/worker-email/src/core/`: email discovery (subject keyword matching, sender normalization) and provider strategy (Gmail, Microsoft, IMAP registry).
- `apps/worker-email/src/adapters/`: Gmail API, Microsoft Graph, IMAP client.

### Key frontend folders

- `apps/dashboard/src/app/`: App Router pages (Clerk-gated under `(dashboard)`).
- `apps/dashboard/src/app/api/`: Next.js API routes — invoices, settings, data-model, webhooks. Most data-model routes proxy to the backend-api service.
- `apps/dashboard/src/components/`: shared UI, shadcn/ui components (style `new-york`, base color `neutral`).

### Database

- `db/migrations/`: SQL migrations for Supabase (run in order; see `db/migrations/README.md`).

## MVP Scope (v1)

In scope:
- Dashboard, All Invoices, Upload Modal, Notifications, General Settings, Data Model (categories, fields, mappings), Auth (Clerk/WorkOS).

Deferred:
- Email Inbox UI, R365/InfoSync OAuth UI, advanced admin features.

## Invoice Status Flow

States:
- Uploaded → Queued → Processing → Ready for Review → Approved → Pushed to Excel
- Failed / Needs Manual Review (branch)

Use these statuses consistently across API, UI, and DB fields.

## Commands (Reference)

**Monorepo root (Turbo + Bun):**
- Install: `bun install`
- Build all: `bun run build` (turbo build)
- Dev all (parallel): `bun run dev`
- Dev specific app: `bun run dev:dashboard` | `dev:api` | `dev:admin` | `dev:dispatcher` | `dev:worker-invoice` | `dev:worker-email`
- Lint all: `bun run lint` (turbo lint)
- Typecheck all: `bun run typecheck` (turbo typecheck)
- Test all: `bun run test` (turbo test)
- Deploy: `bun run deploy` (launches Ink-based deploy-cli)

**Pre-commit verification scripts** (in `scripts/`):
- Full: `bash scripts/verify-all.sh`
- Quick: `bash scripts/verify-all.sh --quick` (skips frontend build)
- Frontend only: `powershell scripts/verify-frontend.ps1`
- Workers only: `powershell scripts/verify-workers.ps1`

### Per-app commands

**Invoice Processor** (`apps/worker-invoice/`) — Bun / TypeScript / Hono:
- Dev: `bun run dev` (port 8083, hot reload)
- Lint: `bun run lint` (Biome)
- Typecheck: `bun run typecheck` (tsc --noEmit)
- No unit tests currently — integration verified via `scripts/verify-workers.ps1` and live pipeline runs.

**Email Intake** (`apps/worker-email/`) — Bun / TypeScript:
- Dev: `bun run dev`
- Typecheck: `bun run typecheck`
- No linter script wired yet; no unit tests currently.

**Backend API** (`apps/api/`) — Bun / TypeScript / Hono:
- Dev: `bun run dev` (port 3003, TZ=UTC)
- Typecheck: `bun run typecheck`

**Dispatcher** (`apps/dispatcher/`) — Bun / TypeScript / Hono:
- Dev: `bun run dev`
- Typecheck: `bun run typecheck`

**Dashboard** (`apps/dashboard/`) — Next.js 16 / Bun:
- Install: `bun install`
- Dev: `bun run dev` (port 3000, Turbopack)
- Build: `bun run build`
- Lint: `bun run lint` (ESLint `eslint-config-next`)
- Typecheck: `bunx tsc --noEmit`
- Unit tests: `bun run test` (Vitest)
- E2E smoke: `bun run test:e2e:smoke` (Playwright)
- Bundle analysis: `bun run analyze:bundle`
- Perf budget: `bun run perf:budget`

**Admin** (`apps/admin/`) — Next.js 16 / Bun:
- Install: `bun install`
- Dev: `bun run dev` (port 3001, Turbopack)
- Lint: `bun run lint`
- Typecheck: `bunx tsc --noEmit`
- Tests: `bun run test` (Vitest)

**OCR Service** (`apps/ocr-service/`) — Python 3.12 / FastAPI:
- Setup: `python3.12 -m venv venv && source venv/bin/activate && pip install -e ".[dev]"`
- Run: `python3.12 -m uvicorn src.main:app --reload --port 8081`
- Lint: `ruff check src/ tests/`
- Typecheck: `mypy src/`
- Tests: `python -m pytest tests/ -v --tb=short`

**MCP Server** (`apps/mcp-server/`) — Bun / TypeScript:
- Dev: `bun run dev`
- Typecheck: `bun run typecheck`

**Deploy CLI** (`apps/deploy-cli/`) — Bun / tsx / Ink:
- Run: `bun run start` (from repo root: `bun run deploy`)

## Style and Conventions

**TypeScript (all apps except ocr-service + all packages):**
- TypeScript strict = true, moduleResolution = bundler.
- Path alias `@/*` maps to `src/*` inside each app.
- Bun runtime for servers; Next.js for dashboard/admin.
- Linter varies: Biome for `worker-invoice`, ESLint (next config) for `dashboard`/`admin`. Other TS apps don't have a linter wired yet.
- Prefer Hono for HTTP services.
- Use `zod` for schema validation at service boundaries.

**React/Next.js (dashboard, admin):**
- ESLint `eslint-config-next` (core-web-vitals + typescript).
- shadcn/ui: style `new-york`, base color `neutral`, CSS variables enabled.
- TanStack Query for client-side data; Supabase SSR client for server components.

**Python (ocr-service only):**
- Python 3.12+, FastAPI, Pydantic v2.
- Ruff: line length 100, select E/F/I/W/UP.
- mypy: `ignore_missing_imports = true`.
- pytest with `asyncio_mode = "auto"`.
- Structured JSON logging via `src/logging_config.py`; avoid `print`.
- Env vars prefixed with `OCR_`.

## API Endpoints

**Invoice Processor** (`apps/worker-invoice/`, Hono):
- `POST /process`: Pub/Sub push (one invoice per request); consumed by Pub/Sub subscription tied to upload and email-intake publishers.
- `GET /health`: Cloud Run health check.

**Backend API** (`apps/api/`, Hono): Org-level config CRUD, recommendations, notifications, admin operations. See `apps/api/src/routes/`.

**OCR Service** (`apps/ocr-service/`, FastAPI):
- `POST /parse-and-extract`: PDF → structured invoice extraction. Request body `{file_path, strategy: "fast"|"hi_res"|"ocr_only", org_context?, max_passes?}`. Response includes `invoices[]` with `extraction + quality + pages` plus parsing metadata.
- `GET /health`: health check.

**Dashboard** (`apps/dashboard/src/app/api/`, Next.js):
- Invoices: upload, GET/PUT by id, approve, export, retry, pdf, duplicate check/resolve, field-mapping (BFF aggregator).
- Data Model: categories, fields, mappings, category-rules, normalization-settings, suggestions (CRUD via backend-api proxy).
- Settings: GET/PUT org settings.
- Webhooks: Clerk.

Validate inputs at route boundaries; raise HTTP 4xx on bad input, 5xx on upstream failure.

## Data and Storage

- **Supabase (PostgreSQL)** for invoice metadata, line items, processing jobs, org config (canonical fields, term mappings, categories, category rules, normalization settings), recommendations, email ingestions. Migrations in `db/migrations/` — apply in order (see `db/migrations/README.md`). Service role key used by workers / packages/shared; row-level security bypassed server-side.
- **Supabase Storage** for stored PDFs (`invoices/{invoice_id}/{filename}`) and email attachments. Single canonical bucket `invoices` (configurable via `SUPABASE_INVOICE_BUCKET`); no GCS for file storage. The OCR service downloads from the same bucket via `OCR_SUPABASE_BUCKET_NAME`.
- **Pub/Sub** for worker triggering. Upload route publishes `{invoice_id, org_id, attempt, source}`; worker decodes from `message.data` (base64 JSON).
- Do not change persistence layer without explicit request; align with existing code.

## Guardrails

- Keep scope aligned with `docs/PRD.md` and existing sprint status.
- Avoid changing public API shapes unless required.
- Avoid adding new tooling or linters without updating CI (`scripts/verify-all.sh` / `.github/workflows/`).
- Do not commit `.env` or credential files.
- Do not `git commit` directly — present commit messages for review first (per user preference).

## Common Pitfalls

- Keep function call signatures and call sites in sync across workspace packages. Shared types flow from `packages/shared` and `packages/invoice`; after changing them, run `bun run typecheck` at the root to catch downstream breaks.
- Run the pipeline (or relevant step tests) after changes to `packages/invoice/src/pipeline/orchestrator.ts` or `packages/invoice/src/steps/*.ts`.
- The worker and OCR service run on different ports locally (8083 vs 8081); confirm `OCR_SERVICE_URL` in the worker's env points to the OCR service.
- The dashboard fetches the aggregated org config for review via `/api/invoices/[id]/field-mapping` — a BFF that fans out to backend-api. If you change org config shapes, update both the backend routes and the BFF.
- `invoices.raw_extraction` only contains fields defined in the OCR service's Pydantic `InvoiceExtraction` schema — not arbitrary raw labels from the PDF. Any UX that assumes vendor-specific labels survive extraction needs a schema extension on the OCR side.

## When You Add Tests

- Dashboard / admin: Vitest under `apps/dashboard/src/**/*.test.ts(x)` and `apps/admin/**`. Playwright E2E under `apps/dashboard/tests/`.
- OCR service: pytest under `apps/ocr-service/tests/`.
- Workers and packages (`worker-invoice`, `worker-email`, `packages/*`): no unit test runner wired yet. When adding, prefer `bun:test` to stay consistent with the Bun stack, and add a `test` script to the package.
- Keep tests aligned with real import paths and actual code.

## If You Need Product Detail

Use `docs/PRD.md` for:
- User journeys, screens, scope.
- Status definitions and error handling behavior.
- Roadmap decisions and deferred features.
