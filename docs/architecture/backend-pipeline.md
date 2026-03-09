# Backend Pipeline

## Overview

The backend pipeline is the core processing engine of Invoice Intelligence. It receives a Pub/Sub message containing an `invoice_id`, downloads the corresponding PDF from Google Cloud Storage, and runs it through an 8-step pipeline that produces structured, classified, review-ready invoice data in the Supabase database.

The pipeline runs inside a **FastAPI processing worker** deployed on Cloud Run (`workers/src/main.py`). Each Pub/Sub push message triggers a single HTTP POST to `/process`, which runs one invoice through the full pipeline synchronously. Cloud Run scales horizontally — multiple invoices process in parallel across separate container instances.

**Where it fits in the system:**

```
Frontend/Email Intake
        |
        v
  Google Cloud Pub/Sub  ──push──>  Processing Worker (this pipeline)
                                          |
                                          v
                                    Supabase (PostgreSQL)
                                    (structured invoice data)
```

The pipeline sits between ingestion (web upload or email intake) and review (frontend dashboard). Its job is to transform a raw PDF into structured, validated, classified invoice data that a human reviewer can approve in seconds.

---

## Architecture Pattern

### Hexagonal Architecture (Ports and Adapters)

The pipeline follows a **hexagonal (ports-and-adapters) architecture**. Domain logic in the pipeline steps depends only on abstract protocols (ports), never on concrete external service implementations (adapters). This separation is enforced through Python's `typing.Protocol`.

```
                    ┌─────────────────────────────────────────┐
                    │              DOMAIN CORE                 │
                    │                                         │
                    │   Pipeline Steps (business logic)        │
                    │   Domain Models (InvoiceRecord, etc.)    │
                    │   Domain Exceptions                      │
                    │   Domain Enums (InvoiceStatus, etc.)     │
                    │                                         │
                    │         depends on PORTS only            │
                    └──────┬──────────┬──────────┬────────────┘
                           │          │          │
                    ┌──────▼───┐ ┌────▼────┐ ┌───▼──────┐
                    │ FileStorage│ │OcrProvider│ │LlmExtractor│  ... (Ports)
                    │ (Protocol) │ │(Protocol) │ │(Protocol)  │
                    └──────┬───┘ └────┬────┘ └───┬──────┘
                           │          │          │
                    ┌──────▼───┐ ┌────▼─────┐ ┌──▼──────────┐
                    │GcsFile   │ │GoogleVision│ │GeminiLlm    │  ... (Adapters)
                    │Storage   │ │OcrProvider │ │Extractor     │
                    └──────────┘ └──────────┘ └─────────────┘
```

**Why this pattern was chosen:**

1. **Testability** — Pipeline steps can be tested with in-memory stub adapters (the codebase includes `INVOICE_TEST_MODE` that returns deterministic stubs).
2. **Swappability** — Switching from Google Vision to Amazon Textract, or from Gemini to GPT-4, requires only a new adapter implementing the same protocol.
3. **Isolation** — Retry logic, timeouts, and error handling live in the adapter layer, keeping pipeline steps focused on business logic.
4. **Dependency direction** — All dependencies point inward toward the domain core. External services never dictate domain structure.

### Key Directories

| Directory | Purpose |
|-----------|---------|
| `workers/src/ports/` | Protocol definitions (interfaces) |
| `workers/src/adapters/` | Concrete implementations of ports |
| `workers/src/pipeline/steps/` | Business logic for each processing step |
| `workers/src/pipeline/orchestrator.py` | Step sequencing, error handling, state machine |
| `workers/src/domain/` | Models, enums, exceptions, events |
| `workers/src/repositories/` | Database access layer (Supabase) |
| `workers/src/utils/` | Shared utilities (retry, PDF, currency, logging) |
| `workers/src/vendors/` | Vendor-specific logic (account mapping) |

---

## Pipeline Steps

The pipeline consists of 8 steps executed in strict sequential order. Each step implements the `PipelineStep` protocol defined in `workers/src/pipeline/steps/base.py`:

```python
class PipelineStep(Protocol):
    stage_name: str
    progress_weight: int  # portion of 0-100 scale

    async def should_run(self, invoice: InvoiceRecord) -> bool: ...
    async def execute(self, invoice: InvoiceRecord) -> InvoiceRecord: ...
```

Every step has:
- **`should_run()`** — Idempotency guard. Checks metadata flags to skip work already completed (enables crash recovery).
- **`execute()`** — Core logic. Receives an `InvoiceRecord`, performs work, persists results to DB, returns the updated record.
- **`progress_weight`** — Percentage of total progress this step represents (all weights sum to 100).

### Step Execution Order and Weights

| # | Step | Class | `stage_name` | Weight | File |
|---|------|-------|-------------|--------|------|
| 1 | Rotate PDF | `RotatePdfStep` | `rotate_pdf` | 5% | `workers/src/pipeline/steps/rotate_pdf.py` |
| 2 | OCR | `OcrStep` | `ocr` | 28% | `workers/src/pipeline/steps/ocr.py` |
| 3 | Extract | `ExtractStep` | `extraction` | 20% | `workers/src/pipeline/steps/extract.py` |
| 4 | Verify Document | `VerifyDocumentStep` | `verification` | 5% | `workers/src/pipeline/steps/verify_document.py` |
| 5 | Duplicate Check | `DuplicateCheckStep` | `duplicate_check` | 5% | `workers/src/pipeline/steps/duplicate_check.py` |
| 6 | Validate | `ValidateStep` | `validation` | 7% | `workers/src/pipeline/steps/validate.py` |
| 7 | Repair Pricing | `RepairPricingStep` | `repair_pricing` | 5% | `workers/src/pipeline/steps/repair_pricing.py` |
| 8 | Classify | `ClassifyStep` | `classification` | 25% | `workers/src/pipeline/steps/classify.py` |

---

### Step 1: Rotate PDF

**Purpose:** Detect and correct sideways/landscape-scanned pages so OCR produces accurate text. Many invoice PDFs arrive with incorrect orientation from scanner hardware.

**Inputs:**
- `invoice.stored_path` — GCS path to the original PDF

**Outputs:**
- `invoice.pdf_bytes` — Corrected PDF bytes stored in-memory on the `InvoiceRecord` (not re-uploaded to GCS)
- `invoice.metadata["rotation_checked"]` = `True`
- `invoice.metadata["was_rotated"]` = `True`/`False`

**Key Logic:**
1. Downloads PDF from GCS via `FileStorage.download()`.
2. Uses PyMuPDF (`fitz`) to analyze each page's text layout. The `auto_rotate()` function in `workers/src/utils/pdf.py` checks if text spans are taller than wide (indicating sideways text) on landscape or pre-rotated pages.
3. Pages that need correction get a 90-degree rotation applied.
4. Corrected bytes are held in-memory (`invoice.pdf_bytes`) for the OCR step — the original GCS file is never modified.

**Idempotency guard:** `invoice.metadata.get("rotation_checked", False)`

**Error conditions:** GCS download failure raises `ProviderError` (retryable).

---

### Step 2: OCR

**Purpose:** Extract raw text from the PDF using Google Cloud Vision API, preserving the tabular layout critical for accurate line-item parsing.

**Inputs:**
- `invoice.pdf_bytes` (from Step 1) or GCS download as fallback
- `invoice.stored_path` (fallback if `pdf_bytes` is `None`)

**Outputs:**
- `invoice.raw_text` — Full document text (all pages concatenated)
- `invoice.page_texts` — Per-page text array (used for batched extraction of large invoices)
- `invoice.confidence_scores["ocr"]` — Average word-level OCR confidence (0.0-1.0)
- Persisted to DB via `invoice_repo.store_raw_text()`

**Key Logic:**
1. Renders each PDF page at 300 DPI using PyMuPDF.
2. Sends each page image to Vision API's `document_text_detection`.
3. Uses a **grid-based row/column grouping algorithm** (in `GoogleVisionOcrProvider._process_page_grid()`) to reconstruct tabular layout:
   - Words are grouped into rows by y-coordinate proximity (tolerance: 15px).
   - Within each row, words are grouped into columns by x-coordinate proximity (tolerance: 25px).
   - Output is tab-separated columnar text that preserves the original invoice table structure.
4. Computes average word-level confidence across all pages.

**Idempotency guard:** `not invoice.raw_text` (skips if OCR text already exists)

**Error conditions:** Vision API errors raise `ProviderError`. Per-page errors include the page number in the error message.

---

### Step 3: Extract

**Purpose:** Use Gemini LLM to extract structured invoice data (header fields, vendor info, line items) from OCR text.

**Inputs:**
- `invoice.raw_text` — OCR output from Step 2
- `invoice.page_texts` — Per-page text (used for batched extraction when page count >= 8)

**Outputs:**
- Invoice header fields: `vendor_name`, `invoice_number`, `invoice_date`, `total_amount`
- `invoice.metadata["Invoice Information"]`, `["Vendor Information"]`, `["Customer Information"]`
- `invoice.metadata["document_type"]`, `["is_invoice_confidence"]` — Document classification
- `invoice.metadata["extraction_confidence"]` — `"high"`, `"medium"`, or `"low"` based on line-item-to-header-total reconciliation
- Line items persisted via `line_item_repo.bulk_upsert()`

**Key Logic:**
1. **Single-shot mode** (< 8 pages): Sends full OCR text to Gemini with `EXTRACTION_PROMPT`. Uses Gemini structured output (`response_schema` = `InvoiceExtractionSchema`) for reliable field names.
2. **Batched mode** (>= 8 pages): Two-pass extraction:
   - Pass 1: Header extraction from page 1 only (`HeaderExtractionSchema`)
   - Pass 2: Line items extracted from each page in parallel (`PageLineItemsSchema`), using `asyncio.gather()`
   - If more than half the pages fail, raises `ExtractionError`
3. **Line item normalization** (`_normalise_line_item()`):
   - Remaps LLM key aliases (e.g., `"qty"` -> `"quantity"`, `"price"` -> `"unit_price"`)
   - Coerces string quantities/prices to numeric types
   - Detects pound-sign weight patterns (e.g., `"10 #"`) and moves them from `unit` to `size`
   - Cross-checks pricing: `extended_price = quantity * unit_price`. Fixes inconsistencies when unambiguous.
4. **Date normalization** (`_normalize_date()`): Handles 10+ date formats (named-month, ISO, EU numeric, US numeric) and normalizes to `YYYY-MM-DD`.
5. **Extraction confidence**: Compares line item sum against header total. >10% discrepancy = `"low"`, any discrepancy = `"medium"`, exact match = `"high"`.
6. Drops line items with blank descriptions.

**Idempotency guard:** `"Invoice Information" not in invoice.metadata`

**Error conditions:**
- No raw text available -> `ExtractionError` (permanent)
- Gemini response truncated (MAX_TOKENS) -> `ProviderError` (retryable)
- Unparseable Gemini response -> Falls back to json5 lenient parser, then raises `ExtractionError` if still unparseable

---

### Step 4: Verify Document

**Purpose:** Determine whether the uploaded document is actually an invoice. Non-invoices (menus, packing slips, receipts, purchase orders, etc.) are flagged so downstream invoice-specific steps can skip them.

**Inputs:**
- `invoice.metadata["document_type"]` — LLM classification from Step 3
- `invoice.metadata["is_invoice_confidence"]` — LLM confidence from Step 3
- `invoice.metadata["Invoice Information"]`, `["Vendor Information"]` — Extracted header fields

**Outputs:**
- `invoice.is_non_invoice` — Boolean flag (persisted to `invoices` table)
- `invoice.metadata["document_verified"]` = `True`
- `invoice.metadata["non_invoice_recommendation"]` — User-facing message with document type and confidence (only if non-invoice)

**Key Logic (three signals):**
1. **Signal 1 — LLM classification:** If `document_type` is in `NON_INVOICE_TYPES` (`receipt`, `packing_slip`, `purchase_order`, `menu`, `statement`, `credit_memo`, `other`), flag as non-invoice.
2. **Signal 2 — Low confidence:** If LLM says "invoice" but `is_invoice_confidence < 0.3`, flag as non-invoice.
3. **Signal 3 — Missing fields heuristic:** If ALL four key fields are missing (invoice number, total, vendor name, date), flag as non-invoice.

**Idempotency guard:** `invoice.metadata.get("document_verified", False)`

**Error conditions:** None specific. This step is pure logic over already-extracted metadata.

**Downstream effect:** Steps 5, 6, and 8 check `invoice.is_non_invoice` in their `should_run()` and skip if `True`. The non-invoice still reaches `ready_for_review` status so the user can see the detection recommendation and override it.

---

### Step 5: Duplicate Check

**Purpose:** Detect potential duplicate invoices (same vendor + invoice number within the same organization). Advisory only — never blocks the pipeline.

**Inputs:**
- `invoice.org_id`, `invoice.vendor_name`, `invoice.invoice_number`

**Outputs:**
- `invoice.duplicate_status` — `"none"` or `"suspected"`
- `invoice.duplicate_of` — ID of the earliest matching invoice (if duplicate)
- `invoice.duplicate_group_id` — UUID grouping all duplicate copies together
- `invoice.metadata["duplicate_checked"]` = `True`

**Key Logic:**
1. **Advisory lock:** Computes a stable lock key from `(org_id, vendor_name, invoice_number)` using MD5 (48-bit signed integer, safe for both Python and JS `Number`). Acquires a Postgres advisory lock to serialize concurrent duplicate checks for the same business key.
2. **Query:** Searches `invoices` table for matching `(org_id, vendor_name, invoice_number)`, excluding the current invoice.
3. **Group management:** If duplicates found, either joins an existing `duplicate_group_id` or creates a new UUID group. The earliest-uploaded invoice is identified as the "original".
4. **Lock release:** Advisory lock is always released in a `finally` block.

**Idempotency guard:** Skips if `invoice.is_non_invoice`, `invoice.metadata.get("duplicate_checked")`, or if `vendor_name`/`invoice_number` is `None`.

**Error conditions:** Database errors during advisory lock/query are not explicitly caught here — they propagate to the orchestrator as unexpected errors.

---

### Step 6: Validate

**Purpose:** Soft validation of extracted data. Checks for missing required fields, unpriced line items, and total mismatches. All findings are stored as advisory recommendations — validation never blocks the pipeline.

**Inputs:**
- `invoice.metadata["Invoice Information"]`, `["Vendor Information"]`
- `invoice.total_amount`
- Line items from `line_item_repo.get_by_invoice_id()`

**Outputs:**
- `invoice.metadata["recommendations"]` — Array of recommendation objects, each with `type` and `message`
- `invoice.metadata["validated"]` = `True`
- `invoice.has_total_mismatch` — Boolean flag

**Key Logic:**
1. **Missing field checks:** Soft-required invoice fields (`number`, `date`, `total`) and vendor fields (`name`). Missing values produce `missing_field` recommendations.
2. **Unpriced item detection:** Finds line items with a description but no `unit_price` or `extended_price`.
3. **Total mismatch:** Computes `line_total + tax + freight + shipping - discount` and compares against `invoice.total_amount`. Uses per-line tax totals if available, falls back to header-level tax. Tolerance: $0.01.
4. **Price-shift detection:** If BOTH unpriced items AND total mismatch are detected, generates a `price_shift` recommendation (indicating the LLM likely misaligned price columns across rows). This is the trigger for Step 7 (Repair Pricing).

**Recommendation types:**

| Type | Meaning |
|------|---------|
| `missing_field` | Required invoice/vendor field is absent |
| `unpriced_item` | Line item has description but no prices |
| `total_mismatch` | Computed total differs from invoice total |
| `price_shift` | Unpriced items + total mismatch (likely row misalignment) |

**Idempotency guard:** Skips if `invoice.is_non_invoice` or `invoice.metadata.get("validated")`

**Error conditions:** None specific. Validation is purely computational.

---

### Step 7: Repair Pricing

**Purpose:** LLM self-correction for price-row misalignment. When Step 6 detects a `price_shift` pattern, this step sends the OCR text and current extracted items back to Gemini with a targeted repair prompt.

**Inputs:**
- `invoice.raw_text` — Original OCR text
- Line items from DB
- `invoice.total_amount` — For reference in the repair prompt
- `invoice.metadata["recommendations"]` — Must contain a `price_shift` recommendation

**Outputs:**
- Updated line items persisted via `line_item_repo.bulk_upsert()`
- Updated `invoice.metadata["recommendations"]` (old `price_shift`/`total_mismatch` replaced with new mismatch check)
- `invoice.metadata["repair_attempted"]` = `True`
- Updated `invoice.has_total_mismatch` flag

**Key Logic:**
1. Loads current line items from DB and formats them as JSON for the repair prompt.
2. Calls Gemini with `REPAIR_PROMPT`, which includes the invoice total for reference, current extracted items, and the full OCR text.
3. Normalizes repaired items using the same `_normalise_line_item()` function from Step 3.
4. Persists repaired items to DB (overwrites previous extraction).
5. Re-runs total mismatch check (`ValidateStep._check_total_mismatch()`) on the repaired items.
6. Updates recommendations: removes old `price_shift` and `total_mismatch`, adds new mismatch results if still present.

**Idempotency guard:** Skips if `invoice.metadata.get("repair_attempted")` or if no `price_shift` recommendation exists. This step runs at most once per invoice.

**Error conditions:** Gemini API failures raise `ProviderError` (retryable).

---

### Step 8: Classify

**Purpose:** Assign each line item to a GL (General Ledger) expense category using Gemini, then apply vendor-specific account number overrides from the `vendor_rules` database table.

**Inputs:**
- Line items from DB (`item_code` and `description` sent to LLM)
- `invoice.vendor_name`, `invoice.org_id` (for account mapping lookup)

**Outputs:**
- Each line item updated with `category` (e.g., `COS-SEAFOOD`, `RESTAURANT SUPPLIES`)
- Each line item updated with `account` and `sub_account` numbers (from vendor rules, if configured)
- All items persisted via `line_item_repo.bulk_upsert()`

**Key Logic:**
1. Formats line items as `item_code : description` pairs.
2. Sends to Gemini with `CLASSIFICATION_PROMPT` containing 52 GL category options.
3. Gemini returns a JSON mapping of `item_code -> category`.
4. If `invoice.vendor_name` exists, applies `AccountMapper.apply_mapping()` which looks up `vendor_rules` for org-specific `(category -> account, sub_account)` overrides.
5. Falls back to `COS-OTHER` for items not matched by the LLM.

**Idempotency guard:** Skips if `invoice.is_non_invoice` or if `line_item_repo.has_classified_items()` returns `True`.

**Error conditions:** Gemini API failures raise `ProviderError` (retryable). Unparseable classification output defaults to empty mapping (all items get `COS-OTHER`).

---

## Orchestrator

The `InvoicePipeline` class (`workers/src/pipeline/orchestrator.py`) is the state machine that sequences steps, manages processing locks, handles failures, and drives the invoice through its status transitions.

### Processing Flow

```python
async def process(self, invoice_id: str, org_id: str, attempt: int = 1) -> None:
```

1. **Load invoice** from DB via `invoice_repo.get_by_id()`. Raises `PermanentError` if not found.
2. **Terminal state guard:** If invoice is already in `ready_for_review`, `approved`, or `exported`, skip entirely.
3. **Release stale locks:** Clears processing locks older than `stale_lock_minutes` (default: 15 minutes) from crashed workers.
4. **Acquire processing lock:** Attempts to acquire an exclusive lock via `job_repo.acquire_lock()`. If another worker holds the lock, skip (return without error).
5. **Set status to `processing`.**
6. **Execute each step sequentially:**
   - Check `step.should_run(invoice)` — skip if already completed (idempotency).
   - Write processing stage to DB as a crash-recovery breadcrumb.
   - Execute with per-step timeout (`asyncio.wait_for`, default: 300s).
   - Advance `ProgressTracker` by step's weight.
7. **On success:** Status -> `ready_for_review`, set `processed_at`, complete the processing job, progress -> 100%.

### Error Handling in the Orchestrator

The orchestrator classifies errors into three categories:

| Exception Type | HTTP Response | Status Set | Behavior |
|---------------|---------------|------------|----------|
| `InvoiceValidationError` | 200 (ack) | `ready_for_review` + `error_message` | Invoice goes to review with the validation error visible to the user |
| `RetryableError` | 500 (nack) | `queued` + `error_message` | Pub/Sub will redeliver the message. Processing job marked as failed |
| `Exception` (unexpected) | 200 (ack) | `failed` + `error_message` | If DB update also fails, wraps both errors in `RetryableError` (500) so Pub/Sub retries |

```
              InvoiceValidationError
             ┌──────────────────────┐
             │  status = ready_for_review
             │  error_message = str(exc)
             │  job = completed
             │  HTTP 200 (ack)
             └──────────────────────┘

              RetryableError (incl. ProviderError, timeouts)
             ┌──────────────────────┐
             │  status = queued
             │  error_message = str(exc)
             │  job = failed
             │  HTTP 500 (nack → Pub/Sub retries)
             └──────────────────────┘

              Unexpected Exception
             ┌──────────────────────┐
             │  TRY: status = failed, job = failed
             │  HTTP 200 (ack)
             │
             │  IF DB also fails:
             │  → RetryableError wrapping both errors
             │  → HTTP 500 (nack → Pub/Sub retries)
             └──────────────────────┘
```

### Progress Tracking

The `ProgressTracker` class (`workers/src/pipeline/progress.py`) maintains a running 0-100 integer representing processing progress. After each step completes (or is skipped), the tracker advances by that step's `progress_weight` and persists the value to the `invoices.progress` column. The frontend polls this value to show a progress bar.

```python
class ProgressTracker:
    def advance(self, invoice_id: str, weight: int) -> None:
        self._current = min(self._current + weight, 100)
        self._repo.update_progress(invoice_id, self._current)

    def complete(self, invoice_id: str) -> None:
        self._current = 100
        self._repo.update_progress(invoice_id, 100)
```

### Concurrency and Locking

- **Processing lock:** `job_repo.acquire_lock(invoice_id, attempt)` ensures only one worker processes a given invoice at a time. Returns `None` if another worker already holds the lock.
- **Stale lock recovery:** `job_repo.release_stale_locks(invoice_id, stale_lock_minutes)` clears locks from workers that crashed without releasing them. Default threshold: 15 minutes.
- **Advisory lock (duplicate check):** Step 5 uses Postgres advisory locks to serialize concurrent duplicate checks for the same `(org, vendor, invoice#)` tuple.

---

## Adapters

Each adapter implements a protocol defined in `workers/src/ports/` and wraps a specific external service with retry logic, timeouts, and error translation.

### GcsFileStorage

**File:** `workers/src/adapters/gcs_storage.py`
**Implements:** `FileStorage` protocol (`workers/src/ports/storage.py`)
**Wraps:** Google Cloud Storage (`google-cloud-storage` SDK)

| Method | Purpose |
|--------|---------|
| `download(stored_path)` | Downloads a PDF from GCS, returns `bytes` |
| `upload(path, data, content_type)` | Uploads bytes to GCS, returns stored path |

**Error handling:** Wraps all exceptions in `ProviderError`. Uses `adapter_retry()` (tenacity) for automatic retries with exponential backoff. Uses `with_timeout()` for per-call timeouts.

**Threading:** GCS SDK is synchronous; calls are wrapped in `asyncio.to_thread()` to avoid blocking the event loop.

**Configuration:**
- `timeout`: `settings.timeout_gcs` (default: 30s)
- `max_retries`: `settings.adapter_max_retries` (default: 3)
- `bucket_name`: `settings.gcs_bucket_name`

---

### GoogleVisionOcrProvider

**File:** `workers/src/adapters/google_vision_ocr.py`
**Implements:** `OcrProvider` protocol (`workers/src/ports/ocr.py`)
**Wraps:** Google Cloud Vision API (`google-cloud-vision` SDK)

| Method | Purpose |
|--------|---------|
| `extract_text(pdf_bytes)` | OCR a PDF, returns `OcrResult` with text, confidence, per-page texts |

**Key implementation details:**
- Renders each PDF page to a 300 DPI PNG image using PyMuPDF.
- Sends each page to `document_text_detection` (not simple `text_detection`).
- **Grid-based layout reconstruction:** Groups detected words into rows by y-coordinate proximity (`row_tolerance=15`), then into columns by x-coordinate proximity (`col_tolerance=25`). Produces tab-separated columnar text.
- Running-average y-anchor for row grouping prevents drift on pages with slight line skew.

**Error handling:** Same pattern as GCS — `ProviderError` wrapping, `adapter_retry()`, `with_timeout()`.

**Configuration:**
- `timeout`: `settings.timeout_vision_ocr` (default: 120s)
- `max_retries`: `settings.adapter_max_retries` (default: 3)

---

### GeminiLlmExtractor

**File:** `workers/src/adapters/gemini_llm.py`
**Implements:** `LlmExtractor` protocol (`workers/src/ports/llm.py`)
**Wraps:** Google Gemini (`google-genai` SDK v1.x, native async)

| Method | Purpose |
|--------|---------|
| `extract_invoice_data(raw_text, page_texts)` | Extract structured invoice data from OCR text |
| `repair_line_items(raw_text, current_items, invoice_total)` | Re-extract line item prices to fix row misalignment |

**Key implementation details:**
- Uses Gemini **structured output** (`response_schema` parameter) with Pydantic schemas for reliable field names.
- Temperature fixed at 0 for deterministic extraction.
- `max_output_tokens=65536` (approximately 1,000 line items capacity).
- Thinking budget set to 0 (`ThinkingConfig(thinking_budget=0)`) for faster responses.
- **Batched extraction** for large invoices (>= 8 pages): header from page 1, line items from all pages in parallel.
- **Fallback parsing:** If Pydantic auto-parse fails, tries `model_validate_json()`, then falls back to json5 lenient parsing (`parse_llm_output()`).
- **Finish reason checking:** Detects `MAX_TOKENS` truncation before accessing response content.
- **Test mode:** Returns deterministic stub data when `INVOICE_TEST_MODE=true`.

**Error handling:**
- Truncated responses (MAX_TOKENS) -> `ProviderError` (retryable)
- Empty responses -> `ProviderError` (retryable)
- Unparseable JSON after all fallback attempts -> `ExtractionError` (permanent)
- API errors -> `ProviderError` (retryable)

**Configuration:**
- `timeout`: `settings.timeout_gemini` (default: 90s)
- `max_retries`: `settings.adapter_max_retries` (default: 3)
- `model`: `settings.gemini_model` (default: `gemini-2.5-flash`)

---

### GeminiLlmClassifier

**File:** `workers/src/adapters/gemini_llm.py` (same file as extractor)
**Implements:** `LlmClassifier` protocol (`workers/src/ports/llm.py`)
**Wraps:** Google Gemini (same SDK)

| Method | Purpose |
|--------|---------|
| `classify_items(items)` | Classify line item descriptions into GL categories |

**Key implementation details:**
- Uses plain JSON response (no `response_schema`) since the output is a simple `{code: category}` mapping.
- Prompt contains 52 GL expense categories.
- Parsed with `parse_llm_output()` (json5 lenient parser).

---

### ImapEmailClient

**File:** `workers/src/adapters/imap_email.py`
**Implements:** `EmailClient` protocol (`workers/src/ports/email_client.py`)
**Wraps:** Python stdlib `imaplib` / `smtplib`

| Method | Purpose |
|--------|---------|
| `connect()` | Connect to IMAP server, select inbox |
| `fetch_invoice_emails(subject_filter, since_days)` | Search for emails matching filter within date window |
| `mark_as_read(uid)` | Mark an email as read |
| `send_reply(to, subject, body)` | Send a reply via SMTP |
| `disconnect()` | Close IMAP connection |

**Key implementation details:**
- Uses `SINCE` date filter for rolling window (configurable via `email_lookback_days`).
- Extracts only PDF attachments (non-PDFs are skipped).
- Returns attachment bytes directly (no disk writes — Cloud Run compatible).
- Synchronous interface (IMAP polling is inherently blocking I/O).

**Note:** This adapter is used by the email intake worker, not directly by the processing pipeline.

---

### PubSubPublisher

**File:** `workers/src/adapters/pubsub_publisher.py`
**Implements:** `MessagePublisher` protocol (`workers/src/ports/publisher.py`)
**Wraps:** Google Cloud Pub/Sub (`google-cloud-pubsub` SDK)

| Method | Purpose |
|--------|---------|
| `publish(message)` | Publish a `PubSubMessage` to the configured topic |

**Key implementation details:**
- Serializes `PubSubMessage` dataclass to JSON bytes.
- Uses `asyncio.to_thread()` to wrap the synchronous Pub/Sub SDK call.
- Used by email intake and frontend API routes to trigger processing (not by the pipeline itself).

---

## Error Handling & Retry Logic

### Exception Hierarchy

All pipeline exceptions derive from `WorkerError` (defined in `workers/src/domain/exceptions.py`):

```
WorkerError
├── RetryableError          → HTTP 500, Pub/Sub retries
│   └── ProviderError       → External service failure (OCR, LLM, GCS)
├── PermanentError          → HTTP 200 (ack), no retry
│   └── ExtractionError     → Unparseable LLM output
└── InvoiceValidationError  → HTTP 200, status = ready_for_review + error
```

**Design principle:** The exception type determines the HTTP response code, which determines whether Pub/Sub retries the message.

### Adapter-Level Retry (Tenacity)

All external service calls use the shared `adapter_retry()` utility (`workers/src/utils/retry.py`):

```python
def adapter_retry(max_attempts=3, min_wait=1.0, max_wait=10.0) -> AsyncRetrying:
    return AsyncRetrying(
        retry=retry_if_exception_type(ProviderError),
        stop=stop_after_attempt(max_attempts),
        wait=wait_exponential(multiplier=1, min=min_wait, max=max_wait),
        before_sleep=before_sleep_log(logger, logging.WARNING),
        reraise=True,
    )
```

| Parameter | Default | Description |
|-----------|---------|-------------|
| `max_attempts` | 3 | Total attempts (1 initial + 2 retries) |
| `min_wait` | 1.0s | Minimum wait between retries |
| `max_wait` | 10.0s | Maximum wait (exponential cap) |
| Retry condition | `ProviderError` only | Only retries on `ProviderError` subclass |

**Backoff pattern:** Exponential — 1s, 2s, 4s, 8s, capped at 10s.

### Per-Call Timeouts

Every external call is wrapped with `with_timeout()`:

```python
async def with_timeout(coro, timeout, operation_name="operation") -> Any:
    try:
        return await asyncio.wait_for(coro, timeout=timeout)
    except TimeoutError:
        raise ProviderError(f"{operation_name} timed out after {timeout}s")
```

Timeout values (configurable via environment):

| Service | Default | Config Key |
|---------|---------|------------|
| Gemini LLM | 90s | `TIMEOUT_GEMINI` |
| Vision OCR | 120s | `TIMEOUT_VISION_OCR` |
| GCS Storage | 30s | `TIMEOUT_GCS` |
| Supabase | 30s | `TIMEOUT_SUPABASE` |

### Per-Step Timeout

The orchestrator wraps each `step.execute()` call with `asyncio.wait_for()`:

```python
invoice = await asyncio.wait_for(
    step.execute(invoice),
    timeout=self._step_timeout,  # default: 300s
)
```

A step timeout raises `RetryableError`, which triggers Pub/Sub retry.

### Pub/Sub-Level Retry

The processing worker's `/process` endpoint translates exceptions to HTTP status codes:

| Scenario | HTTP Code | Pub/Sub Behavior |
|----------|-----------|-----------------|
| Success | 200 | Message acknowledged |
| `RetryableError` | 500 | Message redelivered (with backoff) |
| `PermanentError` | 200 | Message acknowledged (prevents infinite retry) |
| Unexpected error | 200 | Message acknowledged (prevents infinite retry) |
| No message data | 200 | Message acknowledged |
| Missing `invoice_id`/`org_id` | 200 | Message acknowledged |

### Crash Recovery

The pipeline supports crash recovery through multiple mechanisms:

1. **Idempotent steps:** Each step's `should_run()` checks metadata flags in the DB. If a worker crashes mid-pipeline and Pub/Sub redelivers, completed steps are skipped automatically.
2. **Processing stage breadcrumbs:** Before each step, the current stage is written to both `invoices.processing_stage` and `processing_jobs.stage`. After a crash, this shows exactly where processing stopped.
3. **Stale lock recovery:** Locks older than 15 minutes are automatically released when processing starts (`release_stale_locks()`).
4. **Status reset:** On retryable errors, the invoice status is set back to `queued`, allowing the next attempt to start the pipeline fresh (with idempotent step-skipping).

### Failure Modes Summary

| Failure | Effect | Recovery |
|---------|--------|----------|
| GCS download fails | `ProviderError` -> adapter retry (3x) -> `RetryableError` -> Pub/Sub retry | Automatic |
| Vision API error | `ProviderError` -> adapter retry (3x) -> `RetryableError` -> Pub/Sub retry | Automatic |
| Gemini extraction truncated | `ProviderError` (MAX_TOKENS) -> adapter retry -> Pub/Sub retry | Automatic |
| Gemini returns unparseable JSON | `ExtractionError` (permanent) -> status = `failed`, HTTP 200 | Manual review |
| Step timeout (300s) | `RetryableError` -> Pub/Sub retry | Automatic |
| Worker crash mid-pipeline | Stale lock released after 15min, Pub/Sub redelivers, idempotent steps resume | Automatic |
| DB failure during error recording | Both errors wrapped in `RetryableError` -> Pub/Sub retry | Automatic |
| Invoice not found in DB | `PermanentError` -> HTTP 200 (ack) | Manual investigation |

---

## Data Flow Diagram

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         PUB/SUB MESSAGE                                  │
│                 { invoice_id, org_id, attempt }                          │
└───────────────────────────┬─────────────────────────────────────────────┘
                            │
                            v
┌─────────────────────────────────────────────────────────────────────────┐
│                     PROCESSING WORKER (/process)                         │
│                                                                         │
│  1. Decode Pub/Sub envelope (base64 -> JSON)                            │
│  2. Load InvoiceRecord from Supabase                                    │
│  3. Guard: skip if terminal status                                      │
│  4. Release stale locks / acquire processing lock                       │
│  5. Status -> "processing"                                              │
│                                                                         │
│  ┌────────────────────────────────────────────────────────────────────┐ │
│  │                    PIPELINE (8 steps)                               │ │
│  │                                                                    │ │
│  │  ┌──────────────┐    PDF bytes     ┌──────────────┐               │ │
│  │  │ 1. Rotate PDF │──────────────>│ 2. OCR         │               │ │
│  │  │   (PyMuPDF)   │   (in-memory)   │  (Vision API) │               │ │
│  │  │   [GCS DL]    │                │                │               │ │
│  │  └──────────────┘                └───────┬────────┘               │ │
│  │                                          │ raw_text               │ │
│  │                                          │ page_texts             │ │
│  │                                          v                        │ │
│  │                               ┌──────────────────┐                │ │
│  │                               │ 3. Extract        │                │ │
│  │                               │   (Gemini LLM)    │                │ │
│  │                               │                    │                │ │
│  │                               │ -> header fields   │                │ │
│  │                               │ -> line items      │                │ │
│  │                               │ -> doc_type        │                │ │
│  │                               └────────┬─────────┘                │ │
│  │                                        │                          │ │
│  │                                        v                          │ │
│  │                               ┌──────────────────┐                │ │
│  │                               │ 4. Verify Doc     │                │ │
│  │                               │   (heuristics)    │                │ │
│  │                               │                    │                │ │
│  │                               │ -> is_non_invoice  │                │ │
│  │                               └────────┬─────────┘                │ │
│  │                                        │                          │ │
│  │                            ┌───────────┴──────────┐               │ │
│  │                            │ skip if non-invoice   │               │ │
│  │                            v                      v               │ │
│  │                  ┌──────────────────┐   ┌──────────────────┐      │ │
│  │                  │ 5. Duplicate     │   │ (steps 5-8       │      │ │
│  │                  │    Check         │   │  skipped)         │      │ │
│  │                  │  (advisory lock) │   └──────────────────┘      │ │
│  │                  └────────┬─────────┘                             │ │
│  │                           │                                       │ │
│  │                           v                                       │ │
│  │                  ┌──────────────────┐                             │ │
│  │                  │ 6. Validate       │                             │ │
│  │                  │  (soft checks)    │                             │ │
│  │                  │                    │                             │ │
│  │                  │ -> recommendations │                             │ │
│  │                  │ -> total_mismatch  │                             │ │
│  │                  └────────┬─────────┘                             │ │
│  │                           │                                       │ │
│  │               ┌───────────┴──────────────┐                        │ │
│  │               │ price_shift detected?     │                        │ │
│  │               v                          v                        │ │
│  │     ┌──────────────────┐      ┌──────────────────┐               │ │
│  │     │ 7. Repair Pricing │      │ (step 7 skipped)  │               │ │
│  │     │   (Gemini LLM)   │      └────────┬─────────┘               │ │
│  │     │                    │               │                        │ │
│  │     │ -> fixed prices   │               │                        │ │
│  │     └────────┬─────────┘               │                        │ │
│  │              │                          │                        │ │
│  │              └──────────┬───────────────┘                        │ │
│  │                         v                                        │ │
│  │               ┌──────────────────┐                               │ │
│  │               │ 8. Classify       │                               │ │
│  │               │   (Gemini LLM +   │                               │ │
│  │               │    vendor rules)  │                               │ │
│  │               │                    │                               │ │
│  │               │ -> GL categories  │                               │ │
│  │               │ -> account #s     │                               │ │
│  │               └──────────────────┘                               │ │
│  └────────────────────────────────────────────────────────────────────┘ │
│                                                                         │
│  6. Status -> "ready_for_review", progress -> 100%                      │
│  7. Return HTTP 200                                                     │
└─────────────────────────────────────────────────────────────────────────┘
                            │
                            v
                  ┌──────────────────┐
                  │    SUPABASE       │
                  │                    │
                  │  invoices          │  <- header fields, status, metadata
                  │  line_items        │  <- extracted + classified items
                  │  processing_jobs   │  <- audit trail, lock tracking
                  │  vendor_rules      │  <- account mapping overrides
                  └──────────────────┘
                            │
                            v
                  ┌──────────────────┐
                  │  Frontend Review   │
                  │  Dashboard         │
                  └──────────────────┘
```

---

## Configuration

All configuration is managed via environment variables, loaded through Pydantic `BaseSettings` in `workers/src/config.py`. Values can be set via `.env` file or direct environment variables.

### Environment Variables

#### Core Services

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `SUPABASE_URL` | `str` | (required) | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | `str` | (required) | Supabase service role key (bypasses RLS) |
| `GCP_PROJECT_ID` | `str` | `""` | Google Cloud project ID |
| `GCS_BUCKET_NAME` | `str` | `""` | GCS bucket for invoice PDFs |
| `GEMINI_API_KEY` | `str` | `""` | Google Gemini API key |
| `GEMINI_MODEL` | `str` | `"gemini-2.5-flash"` | Gemini model name |
| `PUBSUB_TOPIC` | `str` | `"invoice-processing"` | Pub/Sub topic name |

#### Email Intake

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `EMAIL_USER` | `str` | `""` | IMAP/SMTP username |
| `EMAIL_PASS` | `str` | `""` | IMAP/SMTP password |
| `IMAP_SERVER` | `str` | `"imap.gmail.com"` | IMAP server hostname |
| `SMTP_SERVER` | `str` | `"smtp.gmail.com"` | SMTP server hostname |
| `SMTP_PORT` | `int` | `587` | SMTP port |
| `EMAIL_SUBJECT_FILTER` | `str` | `"Invoice Upload"` | Subject line filter for invoice emails |
| `EMAIL_LOOKBACK_DAYS` | `int` | `3` | Rolling window for IMAP SINCE filter |
| `EMAIL_INTAKE_ORG_ID` | `str` | `""` | Default org ID for email-ingested invoices |
| `EMAIL_INTAKE_LOCATION_ID` | `str` | `""` | Default location ID for email-ingested invoices |
| `EMAIL_INTAKE_DEDUPE_WINDOW_HOURS` | `int` | `72` | Deduplication window for email attachments |

#### Resilience: Timeouts

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `TIMEOUT_GEMINI` | `float` | `90.0` | Per-call timeout for Gemini API (seconds) |
| `TIMEOUT_VISION_OCR` | `float` | `120.0` | Per-call timeout for Vision API (seconds) |
| `TIMEOUT_GCS` | `float` | `30.0` | Per-call timeout for GCS operations (seconds) |
| `TIMEOUT_SUPABASE` | `float` | `30.0` | Timeout for Supabase/PostgREST (seconds) |
| `TIMEOUT_STEP` | `float` | `300.0` | Per-step timeout in the orchestrator (seconds) |

#### Resilience: Retry and Locks

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `ADAPTER_MAX_RETRIES` | `int` | `3` | Max retry attempts per adapter call |
| `ADAPTER_RETRY_MIN_WAIT` | `float` | `1.0` | Minimum wait between retries (seconds) |
| `ADAPTER_RETRY_MAX_WAIT` | `float` | `10.0` | Maximum wait between retries (seconds) |
| `STALE_LOCK_MINUTES` | `int` | `15` | Minutes before a processing lock is considered stale |

#### Feature Flags

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `INVOICE_TEST_MODE` | `bool` | `False` | When `True`, LLM adapters return deterministic stubs instead of calling APIs |
| `LOG_LEVEL` | `str` | `"INFO"` | Logging level (DEBUG, INFO, WARNING, ERROR) |

---

## Key Design Decisions

### 1. Sequential Steps with Idempotent Skip Guards

**Decision:** Steps execute sequentially (not in parallel) with each step checking a metadata flag before running.

**Rationale:** Invoice processing has strict data dependencies (OCR before extraction, extraction before classification). Sequential execution is simpler to reason about and debug. The idempotent skip guards (`should_run()`) provide crash recovery for free — if a worker crashes after step 3 and Pub/Sub redelivers, steps 1-3 are skipped automatically based on persisted metadata flags.

### 2. Soft Validation (Warnings, Not Errors)

**Decision:** The `ValidateStep` produces advisory recommendations but never halts the pipeline. Even invoices with missing fields or total mismatches reach `ready_for_review`.

**Rationale:** In real-world invoice processing, data is frequently messy. Blocking on validation errors would leave invoices stuck in `processing` with no way for users to manually correct them. The "always flow through" approach ensures every invoice reaches the review UI, where users can see warnings and fix issues.

### 3. In-Memory PDF Bytes (No GCS Re-Upload for Rotation)

**Decision:** The `RotatePdfStep` stores corrected PDF bytes on `invoice.pdf_bytes` (in-memory) rather than uploading a rotated copy back to GCS.

**Rationale:** The original uploaded file should never be modified (audit trail). The rotated bytes are only needed by the OCR step in the same pipeline run. Avoiding an extra GCS write saves latency and cost.

### 4. Grid-Based OCR Layout Reconstruction

**Decision:** Vision API word coordinates are reconstructed into rows and columns using proximity-based grouping rather than using raw `full_text_annotation.text`.

**Rationale:** Invoice data is inherently tabular. Vision API's raw text output concatenates words in reading order, losing column alignment. The grid algorithm preserves the tabular structure that the LLM needs to correctly associate descriptions with their prices on the same row. Row tolerance (15px) and column tolerance (25px) are tuned for 300 DPI invoice renders.

### 5. Batched Extraction for Large Invoices

**Decision:** Invoices with 8+ pages use a two-pass extraction strategy (header from page 1, line items from each page in parallel).

**Rationale:** Even with 65K output tokens, very large invoices can hit the MAX_TOKENS limit in a single call. Batching reduces per-call output size while enabling parallel page processing via `asyncio.gather()`. The 8-page threshold was chosen because most invoices under 8 pages fit comfortably in a single 65K-token extraction.

### 6. LLM Self-Repair for Price Misalignment

**Decision:** When validation detects unpriced items combined with a total mismatch (the `price_shift` pattern), the pipeline sends the OCR text back to the LLM with a targeted repair prompt.

**Rationale:** The most common LLM extraction error is price-row misalignment — where the LLM shifts a price from one line item to the next. Rather than accepting the error or requiring manual correction, the repair step gives the LLM a second chance with explicit instructions to match each description to its same-row price. This step runs at most once per invoice (`repair_attempted` flag).

### 7. Advisory Duplicate Detection (Never Blocking)

**Decision:** Duplicate detection flags potential duplicates but never stops the pipeline. The invoice reaches `ready_for_review` with a `duplicate_status = "suspected"` flag.

**Rationale:** False positives in duplicate detection are common (same vendor, same invoice number across different billing periods). Blocking would prevent legitimate invoices from being processed. The advisory approach lets humans make the final call while still surfacing the warning prominently.

### 8. ProviderError as RetryableError Subclass

**Decision:** `ProviderError` inherits from `RetryableError`, making all external service failures retryable by default.

**Rationale:** External service failures (network timeouts, rate limits, transient API errors) are overwhelmingly transient. Making them retryable by default ensures the pipeline self-heals without manual intervention. Only `ExtractionError` (unparseable LLM output) is permanent — and it inherits from `PermanentError` to prevent infinite retry of genuinely broken input.

### 9. Structured Output + Fallback Parsing

**Decision:** Gemini extraction uses structured output (`response_schema` with Pydantic models) as the primary parse strategy, with a json5 lenient parser as fallback.

**Rationale:** Structured output produces reliable, typed field names in most cases. However, Gemini occasionally returns JSON that doesn't validate against the strict Pydantic schema (e.g., extra fields, null where a string was expected). The fallback chain — Pydantic auto-parse -> `model_validate_json()` -> json5 lenient parse — maximizes the chance of extracting useful data from any well-intentioned but imperfect LLM response.

### 10. Three-Tier Timeout Architecture

**Decision:** Timeouts are applied at three levels: per-adapter-call, per-pipeline-step, and per-Pub/Sub-message (Cloud Run request timeout).

**Rationale:**
- **Per-call timeout** (e.g., 90s for Gemini) catches individual API hangs without failing the whole step.
- **Per-step timeout** (300s) catches steps that make multiple calls or enter unexpected loops.
- **Cloud Run timeout** (configured at deployment) is the ultimate safety net.

Each level converts its timeout into the appropriate exception type (`ProviderError` for adapter, `RetryableError` for step), ensuring the correct retry behavior at each level.
