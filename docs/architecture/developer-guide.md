# Developer Guide

## Overview

Invoice Intelligence (II) is an AI-powered invoice processing SaaS built for restaurant operators. It ingests PDF invoices via web upload or email, extracts structured data using OCR and LLM, validates and classifies line items into GL accounts, presents results for human review, and exports approved data to Excel.

This guide covers everything a new engineer needs to set up a local development environment, understand the codebase, run and debug the application, and contribute changes following team conventions.

**Before you start, read these files in order:**

1. `CLAUDE.md` -- repo-level instructions and architecture summary
2. `AGENTS.md` -- agent delivery rules and code conventions
3. `docs/architecture/system-overview.md` -- full architecture diagram and data flow
4. `docs/PRD.md` -- product requirements, user journeys, scope
5. `docs/FOR_YAW.md` -- bugs, pitfalls, and engineering lessons

---

## Prerequisites

### Required Software

| Tool | Version | Notes |
|------|---------|-------|
| **Python** | 3.12+ | Workers require `>=3.12` (see `pyproject.toml`) |
| **Node.js** | 22.x | CI uses Node 22; match locally for consistency |
| **npm** | Comes with Node 22 | Use `npm ci` (not `npm install`) for reproducible installs |
| **Docker** | Latest stable | For building container images locally |
| **Git** | 2.x+ | Standard version control |
| **Google Cloud CLI** (`gcloud`) | Latest | For GCS, Pub/Sub, Vision API, and service account auth |
| **Supabase CLI** (optional) | Latest | Useful for local DB development and migration testing |

### Required Accounts and Access

- **GitHub** -- repository access to `ii-codebase`
- **Google Cloud Platform** -- project access for GCS, Pub/Sub, Vision API, Gemini API
- **Supabase** -- project access for the PostgreSQL database
- **Clerk** -- authentication provider (dev instance keys)
- **Gmail / IMAP** (for email intake testing) -- app password for the intake mailbox

> **Tip:** Ask a team lead for the shared `.env` files for dev/staging. Never commit `.env` files to the repository.

---

## Local Setup

### 1. Clone the Repository

```bash
git clone git@github.com:oaisis/ii-codebase.git
cd ii-codebase
```

### 2. Set Up the Workers (Python Backend)

```bash
cd workers

# Create and activate a virtual environment
python3.12 -m venv .venv
source .venv/bin/activate

# Install all dependencies (includes dev/test tools)
pip install --upgrade pip
pip install -r requirements.txt
```

> **Warning:** The `requirements.txt` includes test and quality tools (pytest, ruff, mypy). The `requirements-prod.txt` is a stripped-down version for Docker builds -- do not use it for local development.

### 3. Set Up the Frontend (Next.js)

```bash
cd frontend

# Install dependencies (use ci for lockfile-based install)
npm ci
```

### 4. Configure Environment Variables

Copy the example files and fill in real values:

```bash
# Workers
cp workers/.env.example workers/.env

# Frontend
cp frontend/.env.example frontend/.env.local
```

Edit each file with your actual credentials. See the [Environment Variables](#environment-variables) section below for a complete reference.

### 5. Set Up Google Cloud Authentication

For local development, authenticate with a service account:

```bash
# Option A: Use Application Default Credentials (recommended for local dev)
gcloud auth application-default login

# Option B: Use a service account key file
export GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json
```

The workers need access to:
- Cloud Vision API (OCR)
- Cloud Storage (PDF files)
- Cloud Pub/Sub (message queue)
- Gemini API (via API key, not service account)

### 6. Apply Database Migrations

Run the `.up.sql` migration files in order against your Supabase project:

```bash
# Via psql (replace $DATABASE_URL with your Supabase connection string)
psql "$DATABASE_URL" -f db/migrations/0001_mvp_baseline.up.sql
psql "$DATABASE_URL" -f db/migrations/0002_add_workers_schema.up.sql
psql "$DATABASE_URL" -f db/migrations/0003_rls_policies.up.sql
psql "$DATABASE_URL" -f db/migrations/0004_rebrand_to_oaisis.up.sql
psql "$DATABASE_URL" -f db/migrations/0005_fix_processing_stage_constraint.up.sql
psql "$DATABASE_URL" -f db/migrations/0006_add_duplicate_detection.up.sql
psql "$DATABASE_URL" -f db/migrations/0007_dashboard_history_query_indexes.up.sql
psql "$DATABASE_URL" -f db/migrations/0008_dashboard_stats_rpc.up.sql
psql "$DATABASE_URL" -f db/migrations/0009_location_inbox_and_guardrails.up.sql
psql "$DATABASE_URL" -f db/migrations/0010_clerk_multi_env_identity.up.sql
psql "$DATABASE_URL" -f db/migrations/0011_add_line_items_delete_policy.up.sql
psql "$DATABASE_URL" -f db/migrations/0012_add_has_total_mismatch.up.sql
psql "$DATABASE_URL" -f db/migrations/0013_add_line_item_tax_amount.up.sql
psql "$DATABASE_URL" -f db/migrations/0014_add_non_invoice_flag.up.sql
psql "$DATABASE_URL" -f db/migrations/0015_add_repair_pricing_stage.up.sql
```

Alternatively, paste each file's contents into the Supabase Dashboard SQL Editor.

See `db/README.md` for the full migration index, rollback instructions, and conventions.

### 7. Seed Vendor Account Mappings (Optional)

After migrations are applied:

```bash
cd workers
python scripts/seed_account_mapping.py <csv_path> <org_id> <vendor_name>
```

---

## Environment Variables

### Workers (`workers/.env`)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `SUPABASE_URL` | Yes | -- | Supabase project URL (e.g., `https://xxx.supabase.co`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | -- | Supabase service role key (has elevated permissions, never expose to frontend) |
| `GCP_PROJECT_ID` | Yes* | `""` | Google Cloud project ID |
| `GCS_BUCKET_NAME` | Yes* | `""` | GCS bucket for invoice PDFs |
| `PUBSUB_TOPIC` | No | `invoice-processing` | Pub/Sub topic name |
| `GEMINI_API_KEY` | Yes* | `""` | Google Gemini API key for LLM extraction/classification |
| `GEMINI_MODEL` | No | `gemini-2.5-flash` | Gemini model to use |
| `EMAIL_USER` | No | `""` | IMAP email address for intake polling |
| `EMAIL_PASS` | No | `""` | IMAP email password / app password |
| `IMAP_SERVER` | No | `imap.gmail.com` | IMAP server address |
| `SMTP_SERVER` | No | `smtp.gmail.com` | SMTP server address |
| `SMTP_PORT` | No | `587` | SMTP port |
| `EMAIL_SUBJECT_FILTER` | No | `Invoice Upload` | Subject line filter for intake emails |
| `EMAIL_LOOKBACK_DAYS` | No | `3` | How many days back to search for emails |
| `EMAIL_INTAKE_ORG_ID` | No | `""` | Organization UUID for email-ingested invoices |
| `EMAIL_INTAKE_LOCATION_ID` | No | `""` | Location UUID for email-ingested invoices |
| `EMAIL_INTAKE_DEDUPE_WINDOW_HOURS` | No | `72` | Deduplication window for email attachments |
| `INVOICE_TEST_MODE` | No | `false` | When true, LLM adapters return mock data |
| `LOG_LEVEL` | No | `INFO` | Logging level (`DEBUG`, `INFO`, `WARNING`, `ERROR`) |
| `ADAPTER_MAX_RETRIES` | No | `3` | Max retry attempts for external API calls |
| `ADAPTER_RETRY_MIN_WAIT` | No | `1.0` | Minimum wait between retries (seconds) |
| `ADAPTER_RETRY_MAX_WAIT` | No | `10.0` | Maximum wait between retries (seconds) |
| `TIMEOUT_GEMINI` | No | `90.0` | Per-call timeout for Gemini API (seconds) |
| `TIMEOUT_VISION_OCR` | No | `120.0` | Per-call timeout for Vision OCR (seconds) |
| `TIMEOUT_GCS` | No | `30.0` | Per-call timeout for GCS operations (seconds) |
| `TIMEOUT_SUPABASE` | No | `30.0` | Per-call timeout for Supabase operations (seconds) |
| `TIMEOUT_STEP` | No | `300.0` | Per-step pipeline timeout (seconds) |
| `STALE_LOCK_MINUTES` | No | `15` | Minutes before a processing lock is considered stale |

*Required for processing invoices. The worker will start without them but processing will fail.

> **Tip:** Set `INVOICE_TEST_MODE=true` to bypass real Gemini/Vision calls during local development. LLM adapters will return mock data, letting you test pipeline orchestration without burning API quota.

### Frontend (`frontend/.env.local`)

| Variable | Required | Description |
|----------|----------|-------------|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Yes | Clerk publishable key (prefixed `pk_test_` for dev) |
| `CLERK_SECRET_KEY` | Yes | Clerk secret key (prefixed `sk_test_` for dev) |
| `NEXT_PUBLIC_CLERK_DOMAIN` | Yes | Clerk domain (e.g., `your-app.clerk.accounts.dev`) |
| `CLERK_WEBHOOK_SIGNING_SECRET_DEV` | No | Clerk webhook signing secret (dev environment) |
| `CLERK_WEBHOOK_SECRET_PROD` | No | Clerk webhook signing secret (production) |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Supabase anon (public) key |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Supabase service role key (server-side only) |
| `GCP_PROJECT_ID` | Yes | Google Cloud project ID |
| `GCS_BUCKET_NAME` | Yes | GCS bucket for invoice PDFs |
| `PUBSUB_TOPIC` | No | Pub/Sub topic name (defaults to `invoice-processing`) |
| `GOOGLE_APPLICATION_CREDENTIALS` | Yes | Path to GCP service account JSON |
| `STRIPE_SECRET_KEY` | No | Stripe secret key (billing features) |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | No | Stripe publishable key |
| `STRIPE_WEBHOOK_SECRET` | No | Stripe webhook signing secret |
| `NEXT_PUBLIC_API_URL` | No | Workers API URL (default: `http://localhost:8000`) |
| `NEXT_PUBLIC_APP_URL` | No | Frontend app URL (default: `http://localhost:3000`) |

> **Warning:** Variables prefixed with `NEXT_PUBLIC_` are embedded into client-side JavaScript at build time. Never put secrets in `NEXT_PUBLIC_` variables.

---

## Running the Application

### Frontend (Next.js)

```bash
cd frontend
npm run dev
```

The dev server starts at `http://localhost:3000` by default.

### Backend Worker (FastAPI)

```bash
cd workers
source .venv/bin/activate
uvicorn src.main:app --host 0.0.0.0 --port 8000 --reload
```

The worker exposes:
- `POST /process` -- Pub/Sub push endpoint (one invoice per request)
- `GET /health` -- health check

> **Note:** In production, Cloud Pub/Sub pushes messages to `/process`. For local testing, you can simulate a Pub/Sub message directly. See [Debugging Guide](#debugging-guide) below.

### Email Intake (Standalone Script)

The email intake runs as a separate Cloud Run Job (cron) in production. To run it locally:

```bash
cd workers
source .venv/bin/activate
python -m src.email_intake
```

This connects to the configured IMAP mailbox, searches for invoices matching `EMAIL_SUBJECT_FILTER`, deduplicates, uploads PDFs to GCS, creates DB records, and publishes Pub/Sub messages.

### Docker Builds (Optional)

Build container images for local testing:

```bash
# Workers (processing pipeline)
cd workers
docker build -t ii-workers .

# Workers (email intake)
cd workers
docker build -f Dockerfile.email-intake -t ii-email-intake .

# Frontend
cd frontend
docker build \
  --build-arg NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_... \
  --build-arg NEXT_PUBLIC_CLERK_DOMAIN=your-app.clerk.accounts.dev \
  --build-arg NEXT_PUBLIC_SUPABASE_URL=https://xxx.supabase.co \
  --build-arg NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ... \
  -t ii-frontend .
```

> **Warning:** The frontend Dockerfile requires `NEXT_PUBLIC_*` build args because Next.js inlines them at build time. Without them, the build succeeds but the app will not connect to Clerk or Supabase at runtime.

---

## Common Development Tasks

### Adding a New Pipeline Step

The processing pipeline is an ordered list of steps, each implementing the `PipelineStep` protocol defined in `workers/src/pipeline/steps/base.py`:

```python
class PipelineStep(Protocol):
    stage_name: str
    progress_weight: int  # portion of 0-100 scale

    async def should_run(self, invoice: InvoiceRecord) -> bool: ...
    async def execute(self, invoice: InvoiceRecord) -> InvoiceRecord: ...
```

**To add a new step:**

1. Create a new file in `workers/src/pipeline/steps/`, e.g., `my_step.py`.
2. Implement a class with `stage_name`, `progress_weight`, `should_run()`, and `execute()`.
3. Register the step in the pipeline assembly in `workers/src/main.py` inside `_build_pipeline()`:
   ```python
   steps = [
       RotatePdfStep(storage, invoice_repo),
       OcrStep(storage, ocr_provider, invoice_repo),
       ExtractStep(extractor, invoice_repo, line_item_repo),
       VerifyDocumentStep(invoice_repo),
       DuplicateCheckStep(invoice_repo),
       ValidateStep(invoice_repo, line_item_repo),
       RepairPricingStep(extractor, invoice_repo, line_item_repo),
       ClassifyStep(classifier, line_item_repo, account_mapper),
       # Add your step here -- order matters!
   ]
   ```
4. If your step introduces a new `processing_stage` value, add a database migration to update the CHECK constraint on `invoices.processing_stage`.
5. Make sure `progress_weight` values across all steps still sum to approximately 100.
6. Write unit tests in `workers/tests/unit/test_<your_step>_step.py`.
7. Run the full test suite: `python -m pytest tests/ -v --tb=short`.

### Adding a Next.js API Endpoint

Frontend API routes live in `frontend/src/app/api/`. Next.js App Router uses file-based routing.

1. Create a new route file, e.g., `frontend/src/app/api/my-endpoint/route.ts`.
2. Export handler functions (`GET`, `POST`, `PUT`, `DELETE`, etc.).
3. Use `requireAuthContext()` to validate the Clerk JWT and get a scoped Supabase client.
4. Follow existing patterns in `frontend/src/app/api/invoices/` for error handling and response formatting.

### Adding a UI Component

The frontend uses shadcn/ui (style: `new-york`, base color: `neutral`, CSS variables enabled).

1. Check if a shadcn/ui primitive exists for your need: browse `frontend/src/components/ui/`.
2. If adding a new shadcn component, use the CLI:
   ```bash
   cd frontend
   npx shadcn@latest add <component-name>
   ```
3. Custom components go in `frontend/src/components/`.
4. Use the path alias `@/*` which maps to `src/*` for imports.
5. Icons come from `lucide-react`.

### Modifying the Database Schema

1. **Never edit** the baseline migration (`0001_mvp_baseline`).
2. Create a new migration file pair:
   ```
   db/migrations/NNNN_<description>.up.sql
   db/migrations/NNNN_<description>.down.sql
   ```
3. Number sequentially (next available `NNNN`).
4. Wrap each migration in `BEGIN; ... COMMIT;` for transactional safety.
5. Test the up migration against your dev Supabase instance.
6. Test the down migration to verify it rolls back cleanly.
7. Update `db/README.md` with a description of the new migration.

---

## Debugging Guide

### Simulating a Pub/Sub Message Locally

The worker expects a Pub/Sub push format. You can simulate it with `curl`:

```bash
# Base64-encode the message payload
PAYLOAD=$(echo -n '{"invoice_id": "your-invoice-uuid", "org_id": "your-org-uuid", "attempt": 1}' | base64)

# Send to the local worker
curl -X POST http://localhost:8000/process \
  -H "Content-Type: application/json" \
  -d "{\"message\": {\"data\": \"$PAYLOAD\", \"messageId\": \"test-123\"}}"
```

### Debugging Pipeline Failures

1. **Check the processing job record** in Supabase:
   ```sql
   SELECT * FROM processing_jobs WHERE invoice_id = 'your-invoice-uuid' ORDER BY created_at DESC;
   ```
   This shows the last stage reached, error messages, and lock status.

2. **Check the invoice record**:
   ```sql
   SELECT id, status, processing_stage, error_message, progress FROM invoices WHERE id = 'your-invoice-uuid';
   ```

3. **Enable debug logging** by setting `LOG_LEVEL=DEBUG` in `workers/.env`.

4. **Run with test mode** (`INVOICE_TEST_MODE=true`) to isolate pipeline orchestration issues from external API failures.

5. **Check for stale locks**: If a worker crashed mid-processing, the lock may not have been released. The pipeline auto-releases locks older than `STALE_LOCK_MINUTES` (default 15), but you can also clear them manually:
   ```sql
   UPDATE processing_jobs SET status = 'failed', error_message = 'Manual cleanup'
   WHERE invoice_id = 'your-invoice-uuid' AND status = 'processing';
   ```

### Testing with Real Invoices Locally

1. Upload a test PDF to your GCS bucket:
   ```bash
   gsutil cp test-invoice.pdf gs://your-bucket/invoices/test-org/test-invoice.pdf
   ```

2. Create an invoice record in Supabase:
   ```sql
   INSERT INTO invoices (id, org_id, location_id, status, original_filename, stored_path, uploaded_at)
   VALUES (
     gen_random_uuid(),
     'your-org-uuid',
     'your-location-uuid',
     'queued',
     'test-invoice.pdf',
     'invoices/test-org/test-invoice.pdf',
     now()
   )
   RETURNING id;
   ```

3. Simulate the Pub/Sub push (see above) with the returned `id` and `org_id`.

4. Monitor the worker logs for step-by-step progress.

### Common Errors and Fixes

| Error | Cause | Fix |
|-------|-------|-----|
| `PermanentError: Invoice {id} not found` | Invoice ID does not exist in Supabase | Verify the invoice was inserted before triggering processing |
| `RetryableError: Step 'X' timed out` | External API call took too long | Increase `TIMEOUT_STEP` or the specific adapter timeout; check network connectivity |
| `google.auth.exceptions.DefaultCredentialsError` | Missing GCP credentials | Run `gcloud auth application-default login` or set `GOOGLE_APPLICATION_CREDENTIALS` |
| `ValidationError: supabase_url / supabase_service_role_key` | Missing required env vars | Copy `.env.example` to `.env` and fill in values |
| `Connection refused` on frontend | Workers not running | Start the worker with `uvicorn src.main:app --port 8000` |
| `NEXT_PUBLIC_*` variables undefined at runtime | Vars not set at build time | Rebuild the frontend after setting env vars |
| `RLS policy violation` | Supabase query blocked by Row Level Security | Ensure the JWT carries the correct `org_id`; check that `current_user_org_id()` resolves correctly |

---

## Code Style and Linting

### Python (Workers)

**Linter/Formatter:** Ruff (configured in `workers/pyproject.toml`)

```toml
[tool.ruff]
target-version = "py312"
line-length = 100
src = ["src", "tests"]

[tool.ruff.lint]
select = ["E", "F", "I", "W", "UP"]
```

Rule groups:
- `E` -- pycodestyle errors
- `F` -- pyflakes
- `I` -- isort (import sorting)
- `W` -- pycodestyle warnings
- `UP` -- pyupgrade (modern Python idioms)

**Type checker:** mypy

```toml
[tool.mypy]
python_version = "3.12"
warn_return_any = true
warn_unused_configs = true
ignore_missing_imports = true
```

**Running linters:**

```bash
cd workers
source .venv/bin/activate

# Lint check
ruff check src/ tests/

# Auto-fix lint issues
ruff check --fix src/ tests/

# Type check
mypy src/

# Run tests
python -m pytest tests/ -v --tb=short

# Run a single test file
python -m pytest tests/unit/test_orchestrator.py -v --tb=short

# Run a specific test by name
python -m pytest tests/ -k "test_process_invoice" -v --tb=short
```

### TypeScript/React (Frontend)

**Linter:** ESLint with `eslint-config-next` (core-web-vitals + TypeScript rules)

Configuration: `frontend/eslint.config.mjs`

**TypeScript:** Strict mode enabled (`strict: true` in `tsconfig.json`), module resolution `bundler`, path alias `@/*` maps to `src/*`.

**Test framework:** Vitest + Testing Library

**Running linters and tests:**

```bash
cd frontend

# Lint
npm run lint

# Type check
npx tsc --noEmit

# Run tests
npm test

# Watch mode tests
npm run test:watch

# Build (verifies compilation)
npm run build

# Performance budget check
npm run perf:budget

# E2E smoke tests (requires Playwright)
npm run test:e2e:smoke
```

### Pre-Commit Checklist

Before pushing, confirm all of these pass:

```bash
# Workers
cd workers && ruff check src/ tests/ && mypy src/ && python -m pytest tests/ -v --tb=short

# Frontend
cd frontend && npm run lint && npx tsc --noEmit && npm test && npm run build
```

These are the same checks that CI runs on every push and PR (see `.github/workflows/ci.yml`).

---

## Git Workflow

### Branching Conventions

- `main` -- protected branch; all changes go through pull requests
- Feature branches: `feat/<short-description>` or `<issue-key>/<short-description>`
- Bug fix branches: `fix/<short-description>`
- Keep branches short-lived; merge frequently

### Commit Message Format

Write clear, descriptive commit messages:

```
<type>: <concise description>

<optional body explaining why, not what>
```

Types: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `ci`

Examples:
```
feat: add repair pricing pipeline step
fix: handle null line item codes in classify step
test: add unit tests for duplicate check step
docs: update migration index in db/README.md
```

### Pull Request Process

1. Create a feature branch from `main`.
2. Make your changes; ensure all linters, type checks, and tests pass locally.
3. Push your branch and open a PR against `main`.
4. Fill in the PR description with:
   - What changed and why
   - Test evidence (commands run, pass/fail)
   - Any docs updated
   - Risks or follow-ups
5. CI must pass (frontend: lint, typecheck, test, build, perf budget; workers: ruff, mypy, pytest).
6. Request review from the appropriate team member (Sachin for architecture/security, Yaw for tooling/speed).
7. Address review feedback; merge after approval.

### Evidence Comment Template

Every completed issue requires an evidence comment (used by both humans and agents):

```markdown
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

### Risks / Follow-ups
- ...
```

### Agent Delivery Rules

These rules apply to automated agent workflows but are good practice for all contributors:

- Treat `agent:ready` as a hard gate -- do not start work if acceptance criteria or test commands are missing from the issue.
- A separate verifier pass (`agent:verify`) is required before human review.
- Do not mark issues `Done` -- only a human reviewer moves issues to Done.
- Keep scope tight: one issue, one bounded deliverable.

---

## Troubleshooting

### Workers Will Not Start

**Symptom:** `ValidationError` on startup complaining about missing fields.

**Cause:** `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are required (no defaults). The `Settings` class in `workers/src/config.py` uses `pydantic-settings` which reads from `.env`.

**Fix:** Ensure `workers/.env` exists and has at minimum:
```
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
```

### Frontend Build Fails with Missing Env Vars

**Symptom:** Build succeeds but app shows blank pages or connection errors.

**Cause:** `NEXT_PUBLIC_*` variables must be present at build time because Next.js inlines them into the client bundle.

**Fix:** Set the variables in `frontend/.env.local` and restart the dev server (or rebuild).

### Tests Fail with External API Calls

**Symptom:** Tests timeout or fail with authentication errors.

**Cause:** Tests are hitting live Gemini, Vision, or other external APIs.

**Fix:** All unit tests must mock external dependencies at the module boundary. Check the test fixtures in `workers/tests/conftest.py` for centralized mock data. If a test is making real API calls, it needs to be patched.

### Stale Processing Locks

**Symptom:** An invoice is stuck in `processing` status and new processing attempts are skipped ("already being processed").

**Cause:** A previous worker crashed without releasing its lock.

**Fix:** The pipeline auto-releases locks older than `STALE_LOCK_MINUTES` (default 15 minutes). If you need to clear it immediately:
```sql
UPDATE processing_jobs SET status = 'failed', error_message = 'Manual lock release'
WHERE invoice_id = '<id>' AND status = 'processing';

UPDATE invoices SET status = 'queued' WHERE id = '<id>';
```

### RLS Policy Errors

**Symptom:** Supabase queries return empty results or throw `permission denied` errors.

**Cause:** Row Level Security policies scope data by `org_id`. The Supabase client must be initialized with the correct auth context.

**Fix:**
- Workers use the **service role key**, which bypasses RLS. Verify `SUPABASE_SERVICE_ROLE_KEY` is set correctly.
- Frontend uses the **anon key** with Clerk JWTs. Verify the `current_user_org_id()` function resolves correctly for your test user.

### Email Intake Not Picking Up Messages

**Symptom:** The email intake script runs but does not find or process invoices.

**Fix checklist:**
1. Verify `EMAIL_USER` and `EMAIL_PASS` are correct (Gmail requires an app password, not your regular password).
2. Check `EMAIL_SUBJECT_FILTER` -- emails must match this subject exactly (default: `Invoice Upload`).
3. Check `EMAIL_LOOKBACK_DAYS` -- only emails within this window are searched.
4. Verify IMAP is enabled on the Gmail account.
5. Check `EMAIL_INTAKE_DEDUPE_WINDOW_HOURS` -- if you are re-sending the same attachment, it may be deduped.

### Known Workarounds

- **Clerk dual-environment identity:** When testing with both dev and prod Clerk instances, ensure the `users` table supports both environment-specific IDs. Do not rely solely on `external_id` -- use the fallback auth lookup across all configured identity columns.
- **Pre-provisioned users:** Invite-only Clerk users must have corresponding `public.users` records and `location_id` assignments in Supabase before they can access data.
- **New DB RPC dependencies:** When adding a new Supabase RPC function that the frontend calls at runtime, always add a graceful fallback or migration guard so pages do not crash before the migration reaches production/schema cache.

---

## Lessons Learned

These lessons come from real development experience on this codebase (documented in `docs/FOR_YAW.md` and team retrospectives). Read these before your first PR.

### Keep Function Signatures and Call Sites in Sync

When you add, remove, or change a function parameter, grep for every caller and update them. A type checker catches some of these, but not all (especially with `**kwargs` or dynamic dispatch). Run the pipeline or tests after any signature change.

### Use Explicit Imports

Prefer module-qualified calls (`module.function()`) or explicit `from module import function` imports. Namespace leaks cause `NameError` at runtime that can hide until code paths are exercised in production. If your IDE shows no errors but the function is not imported, the code will fail.

### Document Return Types

Functions like repository methods that return IDs, domain objects, or `None` should have type hints and/or a one-line docstring. This prevents confusion like treating a string ID as an object with methods. One line of documentation saves hours of debugging.

### Do Not Leave Dead Code or Bare Placeholders

Two function definitions with the same name means the second silently overwrites the first. Empty dictionary values (`'id': ,`) are syntax errors that hide until the code path executes. Use `None` or a `TODO` comment with a runtime check if a value is not yet wired.

### Tests Must Not Hit Live APIs

All unit tests must stub or mock external service calls (Gemini, Vision OCR, GCS, Supabase). Tests should pass without network access or API credentials. Mock at the module boundary, not deep inside the call stack. See `workers/tests/conftest.py` for centralized fixtures.

### Run the Main Path After Changes

"It compiles" is not "it runs." After modifying the orchestrator, any pipeline step, or the email intake, run the code path end-to-end (even with mocks or test mode). The pipeline is the real integration test.

### One Source of Truth for Environment Variables

Use the same env var names in `.env.example`, application code, and documentation. Naming drift (`MONGO_DB` vs `MONGO_DB_NAME`) is a classic "works on my machine" cause. The `Settings` class in `workers/src/config.py` is the canonical source of truth for worker env vars.

### Fail One Invoice, Not the Whole Batch

The pipeline processes each invoice independently inside a try/except. One bad PDF should not kill the batch. Always handle errors at the individual item level and report failures clearly.

### Keep a DB Schema Baseline in Repo

The canonical schema lives in `db/migrations/0001_mvp_baseline.up.sql`. Never edit this file; add new migrations for changes. Without a committed baseline, the database schema drifts from the codebase, making it impossible to set up a fresh environment reliably.

---

## Project Structure Quick Reference

```
ii-codebase/
├── CLAUDE.md                          # Repo instructions (read first)
├── AGENTS.md                          # Agent delivery rules and conventions
├── db/
│   ├── README.md                      # Migration guide
│   └── migrations/                    # Sequential SQL migrations (0001-0015+)
├── docs/
│   ├── PRD.md                         # Product requirements
│   ├── FOR_YAW.md                     # Developer notes, bugs, lessons
│   ├── EXECUTION_PLAYBOOK.md          # Delivery workflow, DoR/DoD
│   ├── delivery-workflow.md           # Linear-first agent delivery contract
│   └── architecture/
│       ├── system-overview.md         # Full architecture diagram
│       └── developer-guide.md         # This file
├── frontend/
│   ├── .env.example                   # Frontend env var template
│   ├── Dockerfile                     # Multi-stage production build
│   ├── package.json                   # Dependencies, scripts
│   ├── eslint.config.mjs             # ESLint configuration
│   ├── tsconfig.json                  # TypeScript configuration
│   ├── next.config.ts                 # Next.js configuration (CSP, standalone output)
│   └── src/
│       ├── app/                       # App Router pages
│       ├── app/api/                   # API routes (invoices, vendor-rules, settings)
│       └── components/                # Shared UI components (shadcn/ui)
├── workers/
│   ├── .env.example                   # Worker env var template
│   ├── Dockerfile                     # Processing worker image
│   ├── Dockerfile.email-intake        # Email intake job image
│   ├── pyproject.toml                 # Ruff, mypy, pytest config
│   ├── requirements.txt               # All dependencies (dev + prod)
│   ├── requirements-prod.txt          # Production-only dependencies
│   └── src/
│       ├── main.py                    # FastAPI entry point, pipeline assembly
│       ├── config.py                  # Settings (pydantic-settings, env vars)
│       ├── email_intake.py            # Standalone email polling script
│       ├── domain/                    # Enums, exceptions, models
│       ├── pipeline/
│       │   ├── orchestrator.py        # InvoicePipeline (step runner, error handling)
│       │   ├── progress.py            # Progress tracking
│       │   └── steps/                 # Pipeline steps (rotate, ocr, extract, etc.)
│       ├── adapters/                  # External service adapters (GCS, Vision, Gemini)
│       ├── repositories/              # Supabase data access layer
│       ├── vendors/                   # Vendor-specific logic, account mapping
│       └── utils/                     # Logging, helpers
├── workers/tests/
│   ├── conftest.py                    # Shared fixtures and mock data
│   ├── unit/                          # Unit tests (one per module)
│   ├── integration/                   # Integration / E2E pipeline tests
│   └── scripts/                       # Test helper scripts
├── infra/                             # Terraform infrastructure definitions
├── scripts/                           # Utility scripts (seeding, etc.)
└── .github/workflows/
    ├── ci.yml                         # CI: lint, typecheck, test, build
    ├── deploy-frontend.yml            # Frontend deploy to Cloud Run
    └── deploy-workers.yml             # Workers deploy to Cloud Run
```

---

## CI/CD Reference

CI runs on every push to `main` and every pull request (`.github/workflows/ci.yml`).

### Frontend Job

1. Checkout code
2. Set up Node.js 22
3. `npm ci`
4. `npm run lint` (ESLint)
5. `npx tsc --noEmit` (TypeScript check)
6. `npm test` (Vitest)
7. `npm run build` (Next.js build with placeholder env vars)
8. `npm run perf:budget` (performance budget check)

### Workers Job

1. Checkout code
2. Set up Python 3.12
3. `pip install -r requirements.txt`
4. `ruff check src/ tests/` (lint)
5. `mypy src/` (type check)
6. `python -m pytest tests/ -v --tb=short` (tests)

Deployment workflows (`deploy-frontend.yml`, `deploy-workers.yml`) trigger on merge to `main` and deploy to Google Cloud Run using Workload Identity Federation.
