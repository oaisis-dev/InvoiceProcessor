# AGENTS.md

This file guides coding agents working in this repository. Keep changes small and aligned with existing tooling and conventions.

## Repo Overview

- `backend/worker-invoice-processor/`: FastAPI invoice processing pipeline (Python 3.12). Event-driven: Pub/Sub trigger, GCS storage, Supabase persistence. Deployed to Cloud Run.
- `backend/worker-email-intake/`: Email intake worker (Python 3.12). Cloud Run Job (cron) that polls email accounts, extracts PDF attachments, uploads to GCS, and publishes Pub/Sub messages.
- `backend/dispatcher/`: Notification dispatch service — renders and delivers in-app + email notifications.
- `backend/api/`: FastAPI backend API service (Cloud Run) — org-level config, normalization, recommendations, notifications, admin panel.
- `backend/mcp-server/`: MCP server for AI tool integration.
- `backend/shared/`: Shared Python library (normalization, repositories, notifications, mailer).
- `frontend/client/`: Next.js App Router UI (TypeScript, Tailwind, shadcn/ui).
- `frontend/admin/`: Admin dashboard for platform management.
- `backend/db/`: SQL migrations for Supabase (shared by frontend and workers).
- `docs/`: Product/architecture context, including `docs/PRD.md`.
- `.github/workflows/ci.yml`: CI for frontend, admin, workers, and dispatcher.

## Build, Lint, Test Commands

### Invoice Processor (Python 3.12) — working directory: `backend/worker-invoice-processor/`

- Install deps:
  - `python3 -m pip install --upgrade pip`
  - `pip install -r requirements.txt`
  - `pip install ruff mypy` (if not in requirements)
- Lint:
  - `ruff check src/ tests/`
- Type check:
  - `mypy src/`
- Tests (all):
  - `python3 -m pytest tests/ -v --tb=short`
- Single test file:
  - `python3 -m pytest tests/unit/test_orchestrator.py -v --tb=short`
- Single test by name:
  - `python3 -m pytest tests/ -k "test_process_invoice" -v --tb=short`

### Email Intake (Python 3.12) — working directory: `backend/worker-email-intake/`

- Install deps:
  - `python3 -m pip install --upgrade pip`
  - `pip install -e ../shared`
  - `pip install -e ".[dev]"`
- Lint:
  - `ruff check src/ tests/`
- Type check:
  - `mypy src/`
- Tests (all):
  - `python3 -m pytest tests/ -v --tb=short`

### Frontend (Next.js) — working directory: `frontend/client/`

- Install deps:
  - `bun install` (package manager: Bun)
- Dev server:
  - `npm run dev`
- Lint:
  - `npm run lint`
- Type check:
  - `npx tsc --noEmit`
- Build:
  - `npm run build`

### Admin — working directory: `frontend/admin/`

- Lint:
  - `npm run lint`
- Type check:
  - `npx tsc --noEmit`

### CI (reference)

See `.github/workflows/ci.yml` for the authoritative CI sequence and versions:
- Invoice Processor: Python 3.12, ruff, mypy, pytest (working directory `backend/worker-invoice-processor/`).
- Email Intake: Python 3.12, ruff, mypy, pytest (working directory `backend/worker-email-intake/`).
- Dispatcher: Python 3.12, ruff, mypy (working directory `backend/dispatcher/`).
- Frontend: Node 22 + Bun, bun install, eslint, tsc, next build.
- Admin: Node 22 + Bun, bun install, eslint, tsc.

## Code Style and Conventions

### Python (backend/worker-invoice-processor, backend/worker-email-intake, backend/dispatcher)

- Formatting/linting via Ruff:
  - Line length 100 (see each service's `pyproject.toml`).
  - Select: E, F, I, W, UP.
- Type checking via mypy:
  - `ignore_missing_imports = true` (expect some third-party libs without stubs).
- Pytest config:
  - `testpaths = ["tests"]`
  - `python_files = test_*.py`, `python_classes = Test*`, `python_functions = test_*`
  - Default opts: `-v --tb=short`
- Naming:
  - Tests follow `test_*.py` and `Test*` classes.
- Imports:
  - Keep imports explicit and module-qualified when appropriate.
- Error handling:
  - Workers: raise domain exceptions (`RetryableError`, `PermanentError`, etc.); FastAPI handler returns 500 for retryable (Pub/Sub retries) and 200 after handling permanent errors.
  - Pipeline is designed to fail one invoice without killing the batch.
- Logging:
  - Modules use structured logging. Prefer `logging` over `print` in non-test code.

### TypeScript/React (frontend/client, frontend/admin)

- ESLint:
  - `frontend/client/eslint.config.mjs` uses `eslint-config-next` (core-web-vitals + typescript).
  - Uses global ignores for `.next/`, `out/`, `build/`, `next-env.d.ts`.
- TypeScript:
  - `strict: true`, `noEmit: true` in `frontend/client/tsconfig.json`.
  - Module resolution: `bundler`.
  - Path alias: `@/*` maps to `src/*`.
- UI system:
  - shadcn/ui configuration in `frontend/client/components.json` (style `new-york`, base color `neutral`, CSS variables enabled).
  - Icons: `lucide-react`.
- **Direct `useEffect` is banned** in `apps/dashboard` and `apps/admin`. An ESLint `no-restricted-syntax` rule warns on every direct call. Use `useMountEffect` (`src/hooks/use-mount-effect.ts`) for genuine mount-only external sync; otherwise derive state inline, handle events in handlers, or reset via `key`. Full rationale + decision tree in `docs/frontend-no-useeffect.md` — **read that before adding any effect**.

## Key Architecture Notes (from docs)

- Processing pipeline is event-driven: Pub/Sub → single invoice per request → sequential steps with DB checkpoints (idempotent, resumable). See `docs/plans/workers-implementation-plan.md`.
- Current runtime auth is Clerk + Supabase. Some docs describe older or target-state auth flows; use `frontend/client/src/app/api/webhooks/clerk/route.ts`, `frontend/client/src/lib/authz.ts`, and `docs/engineer-onboarding-readiness.md` as the current reference set.
- Tests must import from real module paths (avoid fake/legacy import paths).

## Editing Guidelines

- Respect existing folder boundaries: invoice processor code in `backend/worker-invoice-processor/`, email intake code in `backend/worker-email-intake/`, UI in `frontend/client/`, admin in `frontend/admin/`, shared DB migrations in `backend/db/`.
- Keep functions single-purpose; avoid cross-module coupling.
- Do not introduce new linters/formatters without updating CI and configs.
- Prefer small, reversible changes; keep API surface stable when possible.
- If asked to "fix" MCP configs, prefer in-place edits to `~/.codex/config.toml` over remove/re-add, and confirm sandbox/escalation needs first.
- Keep `.github/PULL_REQUEST_TEMPLATE.md` reviewer-facing. Put AI-agent commit, push, and PR-operating instructions in repo docs such as `docs/ai-pr-workflow.md`, not in the PR template itself.

## Agent Delivery Rules (Invoice Intelligence)

- Linear execution assignments must only use `yaw` and `Sachin` unless explicitly changed by user.
- Treat `agent:ready` as a hard gate: do not start implementation if acceptance criteria, required test commands, or required docs updates are missing.
- Require a separate verifier pass (`agent:verify`) before human review.
- Do not mark issues `Done` from agent execution; reserve final state for human-reviewed completion.
- Every completed issue must include an evidence comment with: what changed, exact tests run, docs updated, and residual risks.
- Keep issue scope tight: one issue, one bounded deliverable; avoid opportunistic refactors.
- Automation prompts must explicitly instruct Linear read/write behavior (pull issue from Linear, execute, then update Linear state/labels/comments with evidence). Avoid ambiguous prompts that omit the write-back steps.

## Secrets & Config

- Do not commit `.env` or credentials.
- Workers: `backend/worker-invoice-processor/.env.example` documents env vars (Supabase, GCP, GCS, Pub/Sub, Gemini).
- Email Intake: `backend/worker-email-intake/.env.example` documents env vars (Supabase, GCP, email OAuth/IMAP).
- Frontend: `frontend/client/.env.local.example` documents Clerk, Supabase, `NEXT_PUBLIC_API_URL`, and related frontend env vars.

## Where to Look First

- Pipeline orchestration: `backend/worker-invoice-processor/src/pipeline/orchestrator.py`
- Pipeline steps: `backend/worker-invoice-processor/src/pipeline/steps/` (rotate_pdf, ocr, extract, duplicate_check, validate, classify)
- OCR & LLM: `backend/worker-invoice-processor/src/adapters/google_vision_ocr.py`, `backend/worker-invoice-processor/src/adapters/gemini_llm.py`
- Storage: `backend/worker-invoice-processor/src/adapters/gcs_storage.py`
- DB access: `backend/worker-invoice-processor/src/repositories/` (invoice_repo, line_item_repo, processing_job_repo, vendor_rule_repo)
- Worker entry: `backend/worker-invoice-processor/src/main.py`
- Email intake entry: `backend/worker-email-intake/src/main.py`
- Email providers: `backend/worker-email-intake/src/email_provider_strategy.py`
- Frontend API routes: `frontend/client/src/app/api/`
- UI pages: `frontend/client/src/app/`
- DB migrations: `backend/db/migrations/`, `backend/db/README.md`

## If You Add Tests

- Invoice Processor: place under `backend/worker-invoice-processor/tests/` (unit/ and integration/) and follow pytest naming.
- Email Intake: place under `backend/worker-email-intake/tests/` (unit/) and follow pytest naming.
- Frontend: test infrastructure exists; add component/integration tests as needed and wire tooling/CI if extending.

## Notes on Missing Rules

- No `.cursor` rules or `.github/copilot-instructions.md` were found at repo root.

## Agent Lessons

- When asked for a more comprehensive approach, explicitly review relevant skills and call out which ones are being applied before proceeding.
- When introducing a new DB RPC dependency in frontend runtime paths, always provide a graceful fallback (or explicit migration guard) so pages do not crash before migrations reach production/schema cache.
- For epic closure tasks, reconcile against implemented behavior and contracts in code/tests/docs before changing Linear state; child-issue status alone is not sufficient evidence.
- For Clerk dual-environment setups, never overload `users.external_id` as the only identity key; always support environment-specific IDs (`dev`/`prod`) and auth lookup fallback across all configured identity columns.
- Before marking a deployment-ready auth/permissions issue complete, verify the target environment matches the intended onboarding model. If the environment is still pre-provisioned, confirm `public.users` membership and location assignments; if the environment is meant to support open sign-up, confirm webhook-driven provisioning and org/location creation actually work end-to-end.
- Keep PR templates short and reviewer-centric. Repository operating guidance for AI coding tools belongs in AGENTS/docs, not in reviewer-facing PR text.
