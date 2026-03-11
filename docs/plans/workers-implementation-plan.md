# Workers Implementation Plan — Invoice Intelligence

> Historical note (March 11, 2026): this plan captures the original migration from the old `backend/` codebase into the current `workers/` system. References to `backend/` in this document are source-migration references, not active runtime paths.

## Context

The existing backend (`backend/`) is a monolithic FastAPI app using MongoDB, APScheduler for email polling, and in-process ThreadPoolExecutor for parallel file processing. It lacks idempotency, crash recovery, status tracking during processing, retry logic, and has no connection between the web upload endpoint and the processing pipeline.

We are moving to an event-driven architecture where **Next.js handles all CRUD/UI/Auth** and **Python workers on Cloud Run handle processing only**. The workers receive Pub/Sub messages (one per invoice), run a step-based pipeline (OCR → extraction → validation → classification), and write results to Supabase (Postgres).

**This plan covers the workers only.** A new `workers/` folder at `InvoiceProcessor/workers/` will be written from scratch. Existing code in `backend/` is untouched — domain logic (OCR algorithms, LLM prompts, vendor parsers) is adapted into the new codebase.

---

## Architecture Overview

```
[ Next.js ]  ─── upload PDF ───>  [ GCS Bucket ]
                                        │
             ─── insert invoice row ──> [ Supabase DB ]
                                        │
             ─── publish message ─────> [ Pub/Sub Topic ]
                                              │
                                              ▼
                                   [ Processing Worker (Cloud Run) ]
                                     POST /process  ← Pub/Sub push
                                        │
                                   ┌────┴────────────────────┐
                                   │  Pipeline Steps:        │
                                   │  1. Rotate PDF          │
                                   │  2. OCR (Vision API)    │
                                   │  3. Extract (Gemini)    │
                                   │  4. Validate            │
                                   │  5. Classify (Gemini)   │
                                   └────┬────────────────────┘
                                        │
                                        ▼
                                   [ Supabase DB ]
                                   (status + results)


[ Email Intake (Cloud Run Job, cron) ]
     polls IMAP → extracts PDFs → uploads to GCS → inserts DB row → publishes Pub/Sub
```

**Two deployables:**
1. **Processing Worker** — Cloud Run service, Pub/Sub push trigger, processes one invoice per request
2. **Email Intake** — Cloud Run Job, cron-scheduled (every 5 min), polls IMAP and feeds into the same pipeline

---

## Key Design Decisions

| Decision | Choice | Why |
|----------|--------|-----|
| Framework for worker | FastAPI (minimal) | Single `/process` endpoint + `/health`. Lightweight, team knows it, good request validation |
| Database driver | `supabase-py` with `service_role` key | Uses Supabase Python client. Workers use `service_role` key to bypass RLS. Consistent with the rest of the stack |
| Provider abstraction | Python `Protocol` classes (ports/adapters) | Structural typing, no inheritance, easy to swap OCR/LLM providers and mock in tests |
| Pipeline model | Sequential steps with DB checkpoints | Each step checks if already done → executes → persists result → updates status. Idempotent and resumable |
| Single vs multiple services | Single worker service | Pipeline is sequential per invoice; splitting into multiple services adds latency/complexity without benefit |
| Email intake | Separate Cloud Run Job | Different trigger (cron vs event). Keeps processing worker focused |
| Progress tracking | `progress` SMALLINT column on `invoices` | New migration. Separate column is cleaner than JSONB for Supabase Realtime subscriptions |
| Account mapping | DB-based from start via `vendor_rules` table | Read from `vendor_rules.category_overrides` JSONB. Seed initial data from existing CSV. Org-scoped from day one |
| RLS bypass | Workers use Supabase `service_role` key | Workers process across orgs; they are not user-scoped. `service_role` bypasses RLS automatically |

---

## Folder Structure

```
InvoiceProcessor/workers/
├── pyproject.toml
├── requirements.txt
├── Dockerfile
├── Dockerfile.email-intake
├── .env.example
│
├── src/
│   ├── __init__.py
│   ├── main.py                        # FastAPI app: POST /process (Pub/Sub push), GET /health
│   ├── email_intake.py                # Standalone script for Cloud Run Job (cron)
│   ├── config.py                      # Pydantic Settings: env vars, GCP config
│   │
│   ├── domain/                        # Pure data models, no framework deps
│   │   ├── __init__.py
│   │   ├── models.py                  # InvoiceRecord, LineItem, ProcessingJob dataclasses
│   │   ├── enums.py                   # InvoiceStatus, ProcessingStage, JobStatus, Source
│   │   ├── events.py                  # PubSubMessage dataclass
│   │   └── exceptions.py             # WorkerError, RetryableError, ValidationError, etc.
│   │
│   ├── ports/                         # Interfaces (Protocol classes)
│   │   ├── __init__.py
│   │   ├── ocr.py                     # OcrProvider protocol
│   │   ├── llm.py                     # LlmExtractor, LlmClassifier protocols
│   │   ├── storage.py                 # FileStorage protocol (GCS abstraction)
│   │   ├── email_client.py            # EmailClient protocol
│   │   └── publisher.py               # MessagePublisher protocol
│   │
│   ├── adapters/                      # Concrete implementations of ports
│   │   ├── __init__.py
│   │   ├── google_vision_ocr.py       # OcrProvider → Google Vision API
│   │   ├── gemini_llm.py              # LlmExtractor + LlmClassifier → Gemini 1.5 Flash
│   │   ├── gcs_storage.py             # FileStorage → Google Cloud Storage
│   │   ├── imap_email.py              # EmailClient → stdlib imaplib/smtplib
│   │   └── pubsub_publisher.py        # MessagePublisher → google-cloud-pubsub
│   │
│   ├── repositories/                  # Database access (repository pattern)
│   │   ├── __init__.py
│   │   ├── base.py                    # SupabaseClient wrapper (service_role)
│   │   ├── invoice_repo.py            # InvoiceRepository
│   │   ├── line_item_repo.py          # LineItemRepository
│   │   ├── processing_job_repo.py     # ProcessingJobRepository
│   │   └── vendor_rule_repo.py        # VendorRuleRepository (read vendor_rules + category_overrides)
│   │
│   ├── pipeline/                      # Processing orchestration
│   │   ├── __init__.py
│   │   ├── orchestrator.py            # InvoicePipeline: runs steps, handles idempotency
│   │   ├── progress.py                # ProgressTracker: 0-100 updates to DB
│   │   └── steps/
│   │       ├── __init__.py
│   │       ├── base.py                # PipelineStep Protocol
│   │       ├── rotate_pdf.py          # Step 1: PDF rotation (5% progress)
│   │       ├── ocr.py                 # Step 2: OCR via provider (30% progress)
│   │       ├── extract.py             # Step 3: LLM extraction (30% progress)
│   │       ├── validate.py            # Step 4: Data validation (10% progress)
│   │       └── classify.py            # Step 5: Classification + account mapping (25% progress)
│   │
│   ├── vendors/                       # Vendor-specific logic
│   │   ├── __init__.py
│   │   ├── registry.py                # VendorRegistry: vendor_name → parser dispatch
│   │   ├── base.py                    # VendorParser Protocol
│   │   ├── sysco.py                   # Sysco regex parser (adapted from backend)
│   │   └── account_mapping.py         # Category → GL account mapper (reads from vendor_rules DB)
│   │
│   └── utils/
│       ├── __init__.py
│       ├── pdf.py                     # PDF rotation detection (adapted from autorotate.py)
│       ├── json_parsing.py            # parse_llm_output (json5 + markdown cleanup)
│       └── logging.py                 # Structured JSON logging for Cloud Run
│
├── scripts/
│   └── seed_account_mapping.py        # One-time: loads AccountsMapping.csv into vendor_rules table
│
└── tests/
    ├── __init__.py
    ├── conftest.py                    # Shared fixtures, mock providers
    ├── unit/
    │   ├── __init__.py
    │   ├── test_orchestrator.py
    │   ├── test_ocr_step.py
    │   ├── test_extract_step.py
    │   ├── test_validate_step.py
    │   ├── test_classify_step.py
    │   ├── test_progress.py
    │   ├── test_json_parsing.py
    │   ├── test_sysco_parser.py
    │   └── test_pubsub_handler.py
    └── integration/
        ├── __init__.py
        └── test_pipeline_e2e.py
```

---

## Core Interfaces (Ports)

### OcrProvider — `src/ports/ocr.py`
```python
@dataclass
class OcrResult:
    raw_text: str
    page_count: int
    confidence: float   # 0.0–1.0

class OcrProvider(Protocol):
    async def extract_text(self, pdf_bytes: bytes) -> OcrResult: ...
```
- Accepts raw bytes (no filesystem dependency — Cloud Run friendly)
- Vision implementation adapts the grid-based row/column grouping from `backend/AI_Processing/gv.py:88-149`

### LlmExtractor / LlmClassifier — `src/ports/llm.py`
```python
@dataclass
class ExtractionResult:
    invoice_info: dict
    vendor_info: dict
    customer_info: dict
    line_items: list[dict]
    raw_response: str

class LlmExtractor(Protocol):
    async def extract_invoice_data(self, raw_text: str) -> ExtractionResult: ...

class LlmClassifier(Protocol):
    async def classify_items(self, items: list[dict]) -> dict[str, str]: ...
```
- Gemini implementation preserves exact prompt templates from `backend/AI_Processing/gemini.py:362-404` (extraction) and `gemini.py:148-258` (classification)
- Preserves `parse_llm_output()` with json5 parsing
- Supports `INVOICE_TEST_MODE` for deterministic stubs

### FileStorage — `src/ports/storage.py`
```python
class FileStorage(Protocol):
    async def download(self, stored_path: str) -> bytes: ...
    async def upload(self, path: str, data: bytes, content_type: str) -> str: ...
```

### MessagePublisher — `src/ports/publisher.py`
```python
class MessagePublisher(Protocol):
    async def publish(self, message: PubSubMessage) -> str: ...
```

### EmailClient — `src/ports/email_client.py`
```python
@dataclass
class EmailAttachment:
    filename: str
    content: bytes

@dataclass
class InvoiceEmail:
    message_id: str
    from_email: str
    uid: str
    attachments: list[EmailAttachment]

class EmailClient(Protocol):
    def connect(self) -> None: ...
    def fetch_invoice_emails(self, subject_filter: str) -> list[InvoiceEmail]: ...
    def mark_as_read(self, uid: str) -> bool: ...
    def send_reply(self, to: str, subject: str, body: str) -> None: ...
    def disconnect(self) -> None: ...
```
- Returns attachment bytes directly (no disk writes)
- Adapted from `backend/Mail_Processing/mail.py`

---

## Pipeline Design

### PipelineStep Protocol — `src/pipeline/steps/base.py`
```python
class PipelineStep(Protocol):
    stage_name: str         # e.g., "ocr", "extraction"
    progress_weight: int    # portion of 0-100 scale

    async def should_run(self, invoice: InvoiceRecord) -> bool: ...
    async def execute(self, invoice: InvoiceRecord) -> InvoiceRecord: ...
```

### Orchestrator — `src/pipeline/orchestrator.py`

For each invoice:
1. Load invoice from DB
2. Guard: skip if already in terminal state (`ready_for_review`, `approved`, `exported`)
3. **Acquire processing lock** — call `acquire_processing_lock(invoice_id, attempt)` RPC. Returns job_id if lock acquired, NULL if another worker is already processing this invoice. If NULL → return 200 (let the other worker finish).
4. Set `invoices.status = 'processing'`
5. For each step:
   - Call `should_run()` → skip if already done (idempotency + crash recovery)
   - Write `processing_stage` to DB (crash-safety breadcrumb)
   - Call `execute()` → returns updated invoice
   - Advance progress
6. On completion: set status `ready_for_review`, set `processed_at`, mark job `completed`, progress=100
7. On `ValidationError`: set status `ready_for_review` with `error_message` (human fixes it)
8. On `RetryableError`: set status `queued` (not `failed`), re-raise so Cloud Run returns 500 → Pub/Sub retries. Using `queued` allows the idempotency checks to skip already-completed steps on the retry attempt.
9. On unexpected error: set status `failed`, log full stack trace, ack message (return 200 to prevent infinite retry). Consider routing to dead-letter topic for debugging.

### Idempotency checks per step

| Step | `should_run()` returns False when... |
|------|--------------------------------------|
| Rotate PDF | `invoice.metadata.get("rotation_checked") == True` |
| OCR | `invoice.raw_text` is not None/empty |
| Extract | `invoice.metadata` contains `"Invoice Information"` key |
| Validate | `invoice.metadata.get("validated") == True` |
| Classify | Line items exist in DB with non-null `category` |

---

## Pub/Sub Message Format

```json
{
  "invoice_id": "uuid",
  "org_id": "uuid",
  "attempt": 1,
  "source": "web_upload"
}
```

The `/process` endpoint:
- Decodes base64 Pub/Sub envelope
- Parses message JSON
- Calls `pipeline.process(invoice_id, org_id, attempt)`
- Returns `200` for permanent failures (bad message, validation error) → acks message
- Returns `500` for transient failures (DB down, API timeout) → Pub/Sub retries

---

## Email Intake Worker — `src/email_intake.py`

Runs as a **Cloud Run Job** on cron (every 5 min).

The email intake persists **email-level** and **attachment-level** metadata to dedicated tables so the frontend can render an "Email Inbox" screen showing received emails, their attachments, and the processing status of each.

### New Tables (migration `0003_email_intake.up.sql`)

```sql
CREATE TABLE IF NOT EXISTS email_ingestions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    message_id TEXT NOT NULL,              -- IMAP Message-ID header (idempotency key)
    from_email TEXT NOT NULL,
    subject TEXT,
    received_at TIMESTAMPTZ,               -- Date header from the email
    status TEXT NOT NULL DEFAULT 'received'
        CHECK (status IN ('received', 'processing', 'completed', 'failed')),
    attachment_count SMALLINT NOT NULL DEFAULT 0,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS email_attachments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email_ingestion_id UUID NOT NULL REFERENCES email_ingestions (id) ON DELETE CASCADE,
    invoice_id UUID REFERENCES invoices (id) ON DELETE SET NULL,  -- linked after invoice row created
    filename TEXT NOT NULL,
    content_type TEXT NOT NULL DEFAULT 'application/pdf',
    file_size_bytes INTEGER,
    stored_path TEXT NOT NULL,             -- GCS path
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'queued', 'skipped', 'failed')),
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE UNIQUE INDEX IF NOT EXISTS idx_email_ingestions_message_id ON email_ingestions (org_id, message_id);
CREATE INDEX IF NOT EXISTS idx_email_ingestions_org_created ON email_ingestions (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_attachments_ingestion ON email_attachments (email_ingestion_id);
CREATE INDEX IF NOT EXISTS idx_email_attachments_invoice ON email_attachments (invoice_id);

-- RLS
ALTER TABLE email_ingestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_attachments ENABLE ROW LEVEL SECURITY;

CREATE POLICY email_ingestions_select_org_scope ON email_ingestions
FOR SELECT USING (org_id = current_user_org_id());

CREATE POLICY email_ingestions_write_org_scope ON email_ingestions
FOR ALL USING (org_id = current_user_org_id())
WITH CHECK (org_id = current_user_org_id());

CREATE POLICY email_attachments_select_org_scope ON email_attachments
FOR SELECT USING (
    EXISTS (SELECT 1 FROM email_ingestions e
            WHERE e.id = email_attachments.email_ingestion_id
              AND e.org_id = current_user_org_id())
);

CREATE POLICY email_attachments_write_org_scope ON email_attachments
FOR ALL USING (
    EXISTS (SELECT 1 FROM email_ingestions e
            WHERE e.id = email_attachments.email_ingestion_id
              AND e.org_id = current_user_org_id())
)
WITH CHECK (
    EXISTS (SELECT 1 FROM email_ingestions e
            WHERE e.id = email_attachments.email_ingestion_id
              AND e.org_id = current_user_org_id())
);

-- Trigger
CREATE TRIGGER trg_email_ingestions_set_updated_at
BEFORE UPDATE ON email_ingestions FOR EACH ROW EXECUTE FUNCTION set_updated_at();
```

### Data Flow

```
IMAP Inbox
  │
  ▼
email_ingestions  (one row per email)
  │
  ├── email_attachments  (one row per PDF attachment)
  │       │
  │       ├── stored_path → GCS
  │       └── invoice_id  → invoices table (FK, set after invoice row created)
  │
  └── status: received → processing → completed/failed
```

### Duplicate Prevention Strategy

**Rolling date window + subject filter + DB `message_id` dedup.**

- **No UNSEEN flag** — users reading emails in Outlook/Gmail would cause the worker to skip them. Instead, we use a configurable date window (default: 3 days via `EMAIL_LOOKBACK_DAYS` env var).
- **IMAP search**: `SUBJECT "Invoice Upload" SINCE <3 days ago>` — bounded search, won't fetch entire history.
- **DB dedup**: Before processing, check `email_ingestions` by `message_id`. If exists → skip. This is the real idempotency guarantee.
- **PDF-only**: Non-PDF attachments are ignored (not saved, not recorded).
- **Mark as read**: After successful processing, mark email `\Seen` in IMAP. This is a courtesy (reduces noise in user's inbox) but not relied on for dedup.

### Processing Steps

1. Connect to IMAP
2. Search: `SUBJECT "{subject_filter}" SINCE {today - lookback_days}`
3. For each matching email:
   a. Extract `Message-ID` header
   b. **Idempotency check**: look up `email_ingestions` by `(org_id, message_id)` — skip if already exists
   c. Insert `email_ingestions` row (status=`received`)
   d. For each attachment:
      - **Skip non-PDF**: if filename doesn't end in `.pdf` → ignore
      - Upload PDF bytes to GCS at `emails/{email_ingestion_id}/{filename}`
      - Insert `email_attachments` row (status=`pending`, stored_path set)
      - Insert `invoices` row (status=`queued`, source=`email`)
      - Update `email_attachments.invoice_id` with the new invoice UUID
      - Update `email_attachments.status` = `queued`
      - Publish Pub/Sub message
   e. Update `email_ingestions.status` = `completed`
   f. Mark email as `\Seen` in IMAP (courtesy, not relied on for dedup)
4. Disconnect

### Frontend reads

The Next.js frontend queries these tables directly via Supabase client:
- **Email list screen**: `SELECT * FROM email_ingestions ORDER BY created_at DESC` — shows sender, subject, date, attachment count, status
- **Email detail**: `SELECT * FROM email_attachments WHERE email_ingestion_id = ? ` — shows each attachment filename, size, linked invoice status

---

## Repository Layer

All repos use `supabase-py` with a shared client initialized with `service_role` key (bypasses RLS).

### Base — `src/repositories/base.py`
```python
from supabase import create_client, Client

class SupabaseClientManager:
    """Manages a shared Supabase client using service_role key."""
    def __init__(self, url: str, service_role_key: str):
        self._client: Client = create_client(url, service_role_key)

    @property
    def client(self) -> Client:
        return self._client
```

### InvoiceRepository methods:
- `get_by_id(invoice_id) → InvoiceRecord | None`
- `update_status(invoice_id, status, error_message?)`
- `update_processing_stage(invoice_id, stage)`
- `store_raw_text(invoice_id, raw_text, confidence)`
- `store_extraction_results(invoice_id, metadata, vendor_name, invoice_number, invoice_date, total_amount)`
- `update_progress(invoice_id, progress: int)`
- `set_processed_at(invoice_id, timestamp)`

### LineItemRepository methods:
- `bulk_upsert(invoice_id, items: list[dict]) → int` — calls `upsert_line_items` RPC (atomic delete+insert in a single transaction)
- `has_classified_items(invoice_id) → bool` — idempotency check for classify step
- `get_by_invoice_id(invoice_id) → list[LineItem]`

### ProcessingJobRepository methods:
- `acquire_lock(invoice_id, attempt) → str | None` — calls `acquire_processing_lock` RPC. Returns job_id if lock acquired, None if already running
- `update_stage(job_id, stage)`
- `complete(job_id)` / `fail(job_id, error_message)`

### VendorRuleRepository methods:
- `get_category_overrides(org_id, vendor_name) → dict[str, dict]` — reads `category_overrides` JSONB from `vendor_rules` table
- `get_account_mapping(org_id, vendor_name) → dict[str, dict]` — returns `{category: {account, sub_account}}` mapping

The account mapping data from `config/AccountsMapping.csv` will be seeded into `vendor_rules.category_overrides` via a seed script as part of Phase 2.

---

## Schema Migrations

### Migration `0002_worker_functions.up.sql`

```sql
-- Progress column for Supabase Realtime
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS progress SMALLINT NOT NULL DEFAULT 0;

-- Atomic processing lock: prevents two workers from processing the same invoice.
-- Returns the new job_id if lock acquired, NULL if already running.
CREATE OR REPLACE FUNCTION acquire_processing_lock(
    p_invoice_id UUID,
    p_attempt SMALLINT DEFAULT 1
)
RETURNS UUID
LANGUAGE plpgsql
AS $$
DECLARE
    v_job_id UUID;
BEGIN
    -- Check for an existing running job
    IF EXISTS (
        SELECT 1 FROM processing_jobs
        WHERE invoice_id = p_invoice_id AND status = 'running'
    ) THEN
        RETURN NULL;
    END IF;

    -- Insert new job and return its id
    INSERT INTO processing_jobs (invoice_id, attempt, status, started_at)
    VALUES (p_invoice_id, p_attempt, 'running', NOW())
    RETURNING id INTO v_job_id;

    RETURN v_job_id;
END;
$$;

-- Atomic line item upsert: deletes + inserts in a single transaction.
-- Prevents data loss if insert fails after delete.
CREATE OR REPLACE FUNCTION upsert_line_items(
    p_invoice_id UUID,
    p_items JSONB
)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_count INTEGER;
BEGIN
    DELETE FROM invoice_line_items WHERE invoice_id = p_invoice_id;

    INSERT INTO invoice_line_items (
        invoice_id, sort_order, quantity, size, unit,
        description, item_code, unit_price, extended_price,
        category, account, sub_account, extra
    )
    SELECT
        p_invoice_id,
        (item->>'sort_order')::SMALLINT,
        (item->>'quantity')::NUMERIC(10,3),
        item->>'size',
        item->>'unit',
        item->>'description',
        item->>'item_code',
        (item->>'unit_price')::NUMERIC(12,4),
        (item->>'extended_price')::NUMERIC(12,2),
        item->>'category',
        (item->>'account')::INTEGER,
        (item->>'sub_account')::INTEGER,
        COALESCE(item->'extra', '{}'::JSONB)
    FROM jsonb_array_elements(p_items) AS item;

    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;
```

---

## What Gets Adapted from Existing Code

| Existing file | What to adapt | Target location |
|---|---|---|
| `AI_Processing/gv.py:88-149` | Grid-based OCR post-processing algorithm | `adapters/google_vision_ocr.py` |
| `AI_Processing/gemini.py:362-404` | Extraction prompt template | `adapters/gemini_llm.py` |
| `AI_Processing/gemini.py:148-258` | Classification prompt + 52 categories | `adapters/gemini_llm.py` |
| `AI_Processing/gemini.py:83-102` | `parse_llm_output()` (json5 + fence cleanup) | `utils/json_parsing.py` |
| `AI_Processing/gemini.py:28-81` | Test mode stubs | `adapters/gemini_llm.py` |
| `Vendor_Processing/sysco.py` | Sysco regex parser | `vendors/sysco.py` |
| `Vendor_Processing/preprocessor.py:87-131` | `validate_invoice_data()` | `pipeline/steps/validate.py` |
| `Vendor_Processing/preprocessor.py:20-61` | `account_mapping()` logic (rewritten to read from DB) | `vendors/account_mapping.py` |
| `File_Handling/autorotate.py` | Rotation detection + correction | `utils/pdf.py` |
| `Mail_Processing/mail.py` | IMAP connect, extract attachments, send reply | `adapters/imap_email.py` |

**Key adaptation changes:**
- All functions become async where they call external services
- File paths → bytes (no local filesystem dependency)
- Hardcoded creds path → Application Default Credentials (ADC)
- `logging.basicConfig` per module → single structured JSON logger to stdout
- `print()` statements → `logger.info/warning`

---

## Dependencies — `requirements.txt`

```
# Web framework (for Pub/Sub push endpoint)
fastapi==0.115.12
uvicorn==0.34.1

# Database (Supabase client with service_role)
supabase==2.13.0

# Google Cloud
google-cloud-vision==3.10.1
google-cloud-storage==2.19.0
google-cloud-pubsub==2.24.0
google-generativeai==0.8.4

# PDF processing
PyMuPDF==1.25.5

# Config & parsing
pydantic-settings==2.7.1
python-dotenv==1.1.0
json5==0.12.0

# Testing & quality gates
pytest==8.3.5
pytest-asyncio==0.24.0
ruff>=0.4.0
mypy>=1.10.0
```

---

## Implementation Phases

### Phase 1: Foundation (scaffold + domain + config)
Files to create:
- `workers/pyproject.toml` (includes ruff + mypy config), `requirements.txt`, `.env.example`
- `src/__init__.py`, `src/config.py`
- `src/domain/` — all models, enums, events, exceptions
- `src/ports/` — all Protocol interfaces
- `src/repositories/base.py` — SupabaseClientManager
- `src/utils/logging.py`, `src/utils/json_parsing.py`
- `tests/conftest.py` — shared fixtures and mock providers
- `tests/unit/test_json_parsing.py` — TDD: tests for parse_llm_output
Quality gate: `ruff check src/ && mypy src/ && python -m pytest tests/ -v --tb=short`

### Phase 2: Repository layer + account mapping seed
Files to create:
- `src/repositories/invoice_repo.py`
- `src/repositories/line_item_repo.py`
- `src/repositories/processing_job_repo.py`
- `src/repositories/vendor_rule_repo.py` (reads `category_overrides` JSONB for account mapping)
- `scripts/seed_account_mapping.py` — one-time script to load `backend/config/AccountsMapping.csv` into `vendor_rules.category_overrides`
- `tests/unit/test_invoice_repo.py`, `test_line_item_repo.py`, `test_processing_job_repo.py`
Quality gate: `ruff check src/ && mypy src/ && python -m pytest tests/ -v --tb=short`

### Phase 3: Adapters (processing worker)
Files to create:
- `src/adapters/google_vision_ocr.py` — adapt OCR grid algorithm
- `src/adapters/gemini_llm.py` — adapt LLM prompts + stubs
- `src/adapters/gcs_storage.py`
- `src/adapters/pubsub_publisher.py`
- `tests/unit/test_ocr_adapter.py`, `test_gemini_adapter.py`
Quality gate: `ruff check src/ && mypy src/ && python -m pytest tests/ -v --tb=short`

### Phase 4: Pipeline steps + orchestrator
Files to create:
- `src/utils/pdf.py` — adapt rotation logic
- `src/vendors/sysco.py`, `src/vendors/account_mapping.py`, `src/vendors/registry.py`
- `src/pipeline/steps/` — all 5 steps
- `src/pipeline/progress.py`
- `src/pipeline/orchestrator.py`
- `tests/unit/test_orchestrator.py`, `test_ocr_step.py`, `test_extract_step.py`, `test_validate_step.py`, `test_classify_step.py`, `test_progress.py`, `test_sysco_parser.py`
Quality gate: `ruff check src/ && mypy src/ && python -m pytest tests/ -v --tb=short`

### Phase 5: Processing worker entry point + deployment
Files to create:
- `src/main.py` — FastAPI app with `/process` and `/health`
- `Dockerfile`
- `tests/unit/test_pubsub_handler.py`
- `tests/integration/test_pipeline_e2e.py`
Quality gate: `ruff check src/ && mypy src/ && python -m pytest tests/ -v --tb=short`

### Phase 6: Email intake worker
Files to create:
- `src/adapters/imap_email.py` — adapt IMAP/SMTP logic from `backend/Mail_Processing/mail.py`
- `src/email_intake.py` — standalone cron script (connects to IMAP, extracts PDFs, uploads to GCS, inserts DB rows, publishes Pub/Sub)
- `Dockerfile.email-intake`
- `tests/unit/test_email_intake.py`
Quality gate: `ruff check src/ && mypy src/ && python -m pytest tests/ -v --tb=short`

---

## Deployment Notes

- **Cloud Run timeout**: Set to **15 minutes** (`--timeout=900`). Multi-page PDFs through Vision API (20-40s) + Gemini extraction (30-60s) + classification (30-60s) can exceed the 5-minute default.
- **Cloud Run memory**: **2 GB minimum** (`--memory=2Gi`). PyMuPDF + Vision API on large PDFs requires significant memory.
- **Pub/Sub retry policy**: Configure exponential backoff (min 10s, max 600s) and dead-letter topic after 5 failed attempts.
- **Email intake concurrency**: Set Cloud Scheduler to `forbid` concurrent executions — prevents overlap if a run exceeds 5 minutes.
- **GCS filename sanitization**: Email attachment filenames must be sanitized (strip path separators, limit length) or replaced with UUIDs before use in GCS paths. Original filename stored in `email_attachments.filename`.
- **Secrets**: Use Google Secret Manager for `SUPABASE_SERVICE_ROLE_KEY` and `GEMINI_API_KEY` in production. `.env` for local development only.

---

## Verification

1. **Unit tests**: `cd workers && python -m pytest tests/unit/ -v`
2. **Lint + type check**: `ruff check src/ && mypy src/`
3. **Integration test** (requires test Postgres):
   - Run migration against test DB
   - Execute `test_pipeline_e2e.py` with stub providers
4. **Local smoke test**:
   - Start worker: `uvicorn src.main:app --port 8080`
   - POST a fake Pub/Sub message to `http://localhost:8080/process`
   - Verify invoice status transitions in DB
5. **Docker build**: `docker build -t invoice-worker .`
