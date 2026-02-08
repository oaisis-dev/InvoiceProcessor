# AGENTS.md

This file guides coding agents working in this repository. Keep changes small and aligned with existing tooling and conventions.

## Repo Overview

- `backend/`: FastAPI invoice processing pipeline (Python).
- `frontend/`: Next.js App Router UI (TypeScript, Tailwind, shadcn/ui).
- `docs/`: Product/architecture context, including `docs/PRD.md`.
- `.github/workflows/ci.yml`: CI commands for backend and frontend.

## Build, Lint, Test Commands

### Backend (Python 3) — working directory: `backend/`

- Install deps:
  - `python3 -m pip install --upgrade pip`
  - `python3 -m pip install -r requirements.txt`
  - `python3 -m pip install ruff mypy`
- Lint:
  - `ruff check .`
- Type check:
  - `mypy --ignore-missing-imports services/ api/ db/`
- Tests (all):
  - `python3 -m pytest tests/ -v --tb=short`
- Single test file:
  - `python3 -m pytest tests/test_processor.py -v --tb=short`
- Single test by name:
  - `python3 -m pytest tests/test_processor.py -k "test_process_invoice_file" -v --tb=short`

### Frontend (Next.js) — working directory: `frontend/`

- Install deps:
  - `npm ci`
- Dev server:
  - `npm run dev`
- Lint:
  - `npm run lint`
- Type check:
  - `npx tsc --noEmit`
- Build:
  - `npm run build`

### CI (reference)

See `.github/workflows/ci.yml` for the authoritative CI sequence and versions:
- Backend: Python 3.10, ruff, mypy, pytest
- Frontend: Node 22, npm ci, eslint, tsc, next build

## Code Style and Conventions

### Python (backend)

- Formatting/linting via Ruff:
  - Line length 120 (`backend/pyproject.toml`).
  - Lint rules: `E`, `F`, `I`, `W` with `E501` ignored.
- Type checking via mypy:
  - `ignore_missing_imports = true` (expect some third-party libs without stubs).
- Pytest config:
  - `testpaths = ["tests"]`
  - `python_files = test_*.py`, `python_classes = Test*`, `python_functions = test_*`
  - Default opts: `-v --tb=short`
- Naming:
  - Tests follow `test_*.py` and `Test*` classes.
- Imports:
  - Keep imports explicit and module-qualified when appropriate (see `docs/FOR_YAW.md`).
- Error handling:
  - FastAPI routes raise `HTTPException` on invalid input (`backend/api/routes/*.py`).
  - Pipeline is designed to fail one invoice without killing the batch (see `docs/FOR_YAW.md`).
- Logging:
  - Modules configure logging with a standard format. Prefer `logging` over `print` in non-test code.

### TypeScript/React (frontend)

- ESLint:
  - `frontend/eslint.config.mjs` uses `eslint-config-next` (core-web-vitals + typescript).
  - Uses global ignores for `.next/`, `out/`, `build/`, `next-env.d.ts`.
- TypeScript:
  - `strict: true`, `noEmit: true` in `frontend/tsconfig.json`.
  - Module resolution: `bundler`.
  - Path alias: `@/*` maps to `src/*`.
- UI system:
  - shadcn/ui configuration in `frontend/components.json` (style `new-york`, base color `neutral`, CSS variables enabled).
  - Icons: `lucide-react`.

## Key Architecture Notes (from docs)

- Processing pipeline is orchestrated by scheduler + processor; keep single responsibility boundaries.
- Avoid mismatched call signatures and namespace errors (lessons in `docs/FOR_YAW.md`).
- Tests must import from real module paths (avoid fake/legacy import paths).

## Editing Guidelines

- Respect existing folder boundaries: backend Python code stays in `backend/`, UI in `frontend/`.
- Keep functions single-purpose; avoid cross-module coupling.
- Do not introduce new linters/formatters without updating CI and configs.
- Prefer small, reversible changes; keep API surface stable when possible.
- If asked to “fix” MCP configs, prefer in-place edits to `~/.codex/config.toml` over remove/re-add, and confirm sandbox/escalation needs first.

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
- Environment variables are documented in `.env.example` (check for naming consistency).

## Where to Look First

- Pipeline orchestration: `backend/scheduler/jobs.py`
- Single invoice processing: `backend/services/processor.py`
- OCR & LLM: `backend/AI_Processing/gv.py`, `backend/AI_Processing/gemini.py`
- File outputs: `backend/File_Handling/file_handling.py`
- DB access: `backend/db/connection.py`, `backend/db/store_metadata.py`, `backend/db/store_lineitems.py`
- API routes: `backend/api/routes/`
- UI pages: `frontend/src/app/`

## If You Add Tests

- Backend: place under `backend/tests/` and follow pytest naming.
- Frontend: no test runner configured yet; add only if you also wire tooling and CI.

## Notes on Missing Rules

- No `.cursor` rules or `.github/copilot-instructions.md` were found at repo root.

## Agent Lessons

- When asked for a more comprehensive approach, explicitly review relevant skills and call out which ones are being applied before proceeding.
