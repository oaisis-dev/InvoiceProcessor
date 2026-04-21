# OCR Service

AI-powered document parsing and structured invoice extraction. Built for [Invoice Intelligence](https://useoptimal.ai) — extracts structured metadata and line items from PDF invoices using multi-pass LLM extraction with quality scoring.

## Architecture

```
POST /parse-and-extract
  │
  ├── Layer 1: Parsing (tiered by strategy)
  │   ├── fast     → Unstructured (local, text extraction)
  │   ├── hi_res   → LlamaParse (cloud AI, layout detection + tables)
  │   └── ocr_only → LlamaParse (cloud AI, scanned document OCR)
  │
  ├── Layer 2: Extraction (Gemini Pro + Midday-pattern prompts)
  │   ├── Pass 1: Standard prompt (exits early if quality >= threshold)
  │   ├── Pass 2: Chain-of-thought + format hints
  │   ├── Pass 3: Field-specific re-extraction (parallel)
  │   └── Pass 4: Cross-field math validation
  │
  └── Response: structured extraction + quality score (0-100)
```

**Key design decisions:**
- **Tiered parsing** — fast local parsing for digital PDFs, cloud AI for complex/scanned docs
- **Gemini Pro** native structured output (JSON schema) for Pydantic-based extraction
- **Midday-pattern** composable prompts, confidence-weighted merging, field-level re-extraction
- **Quality-gated** multi-pass — exits early when score >= threshold, saves cost on clean invoices
- **Structured logging** with tail sampling — keep 100% of errors, sample 5% of happy paths
- **Synchronous HTTP** — called by the Invoice Processor, no Pub/Sub needed

## Host dependencies

### Tesseract (optional on-error OCR fallback)

The engine falls back to Tesseract-rasterize-and-OCR when the primary Gemini
call fails (timeout, rate-limit, quota exhausted). This keeps the service
functional during Gemini outages. Without Tesseract installed locally the
fallback simply logs a warning and surfaces the original Gemini failure —
the happy path is unaffected.

Install the binary if you want the fallback:

| OS | Command |
|---|---|
| Windows | `choco install tesseract` (Chocolatey) OR installer from [UB Mannheim](https://github.com/UB-Mannheim/tesseract/wiki) |
| macOS | `brew install tesseract` |
| Linux (Debian/Ubuntu) | `sudo apt install tesseract-ocr` |
| Linux (RHEL/Fedora) | `sudo dnf install tesseract` |

Verify: `tesseract --version` should print the installed version. The
`pytesseract` Python wrapper is a direct dep and installs with the service.

## Tech Stack

| Component | Technology |
|---|---|
| Framework | FastAPI (Python 3.12+) |
| PDF Parsing (fast) | Unstructured (`partition_pdf`) |
| PDF Parsing (hi_res/ocr) | LlamaParse (cloud AI) |
| LLM | Gemini Pro (native JSON schema output) |
| Schemas | Pydantic v2 |
| Storage | Supabase Storage |
| Logging | Structured JSON + tail sampling |

## Setup

### Prerequisites

- Python 3.12+
- Supabase project with a storage bucket
- Gemini API key
- LlamaParse API key (optional, for hi_res/ocr_only strategies)

### Install

```bash
python3.12 -m venv venv
source venv/bin/activate
pip install -e ".[dev]"
```

### Configure

```bash
cp .env.example .env
# Edit .env with your values
```

Required environment variables:

| Variable | Description |
|---|---|
| `OCR_SUPABASE_URL` | Supabase project URL (`https://xxx.supabase.co`) |
| `OCR_SUPABASE_SERVICE_KEY` | Supabase service_role key |
| `OCR_SUPABASE_BUCKET_NAME` | Supabase storage bucket name |
| `OCR_GEMINI_API_KEY` | Gemini API key |

Optional:

| Variable | Default | Description |
|---|---|---|
| `OCR_LLAMA_CLOUD_API_KEY` | `""` | LlamaParse API key (for hi_res/ocr_only) |
| `OCR_MAX_PASSES` | `4` | Max extraction passes (1-4) |
| `OCR_QUALITY_THRESHOLD` | `70` | Quality score threshold for early exit |
| `OCR_TIMEOUT_PARSING` | `120` | Parsing timeout (seconds) |
| `OCR_TIMEOUT_LLM` | `60` | LLM call timeout (seconds) |
| `OCR_SAMPLE_RATE` | `0.05` | Tail sampling rate for happy-path requests |
| `OCR_SLOW_REQUEST_THRESHOLD_MS` | `10000` | Slow request threshold (always logged) |
| `OCR_VIP_USER_IDS` | `""` | Comma-separated user IDs (always logged) |

### Run locally

```bash
source venv/bin/activate
python3.12 -m uvicorn src.main:app --reload
```

### Run tests

```bash
python -m pytest tests/ -v --tb=short
```

### Lint and type check

```bash
ruff check src/ tests/
mypy src/
```

## API

### `POST /parse-and-extract`

Parse a PDF from Supabase Storage and extract structured invoice data.

**Request:**
```json
{
  "file_path": "invoices/abc123.pdf",
  "strategy": "fast",
  "user_id": "user-456",
  "org_context": {
    "company_name": "Joe's Pizza",
    "known_vendors": ["Sysco", "US Foods"]
  },
  "max_passes": 4
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `file_path` | string | required | Path to file in Supabase storage bucket |
| `strategy` | string | `"fast"` | `fast`, `hi_res`, or `ocr_only` (see below) |
| `user_id` | string | `null` | User ID for logging and tail sampling |
| `org_context` | object | `null` | Company name + known vendors for better extraction |
| `max_passes` | int | `4` | Override max extraction passes |

**Response:**
```json
{
  "extraction": {
    "invoice_number": "INV-2026-0342",
    "invoice_date": "2026-03-15",
    "due_date": "2026-04-14",
    "vendor_name": "Sysco Corporation",
    "vendor_address": "1390 Enclave Parkway, Houston TX 77077",
    "total_amount": 1847.23,
    "subtotal": 1706.69,
    "tax_amount": 140.54,
    "tax_rate": 8.25,
    "currency": "USD",
    "line_items": [
      {
        "description": "Mozzarella Cheese 5lb",
        "quantity": 3,
        "unit_price": 45.00,
        "total": 135.00,
        "unit_of_measure": "CS"
      }
    ]
  },
  "quality": {
    "score": 95,
    "issues": [],
    "missing_critical": [],
    "invalid_fields": [],
    "passes_used": 1
  },
  "parsing": {
    "strategy_used": "fast",
    "page_count": 2,
    "tables_found": 1
  },
  "processing_time_ms": 2340
}
```

### `GET /health`

```json
{"status": "ok"}
```

## Parsing Strategies

Three tiers of document parsing, each suited to different document types:

### `fast` — Local text extraction (Unstructured)

```json
{"file_path": "invoices/digital-invoice.pdf", "strategy": "fast"}
```

- Runs **locally** using Unstructured's `partition_pdf`
- Extracts the text layer already embedded in the PDF — no OCR
- **Best for:** Clean digital PDFs (most modern invoices)
- **Speed:** ~200ms-2s
- **Cost:** Free (no API calls)
- **Limitation:** Won't work on scanned/photographed documents with no text layer

### `hi_res` — AI-powered parsing (LlamaParse)

```json
{"file_path": "invoices/complex-invoice.pdf", "strategy": "hi_res"}
```

- Calls **LlamaParse cloud API** with AI/VLM-powered layout detection
- Understands complex layouts: nested tables, multi-column, headers/footers
- Returns structured markdown with tables preserved
- **Best for:** Complex multi-page invoices, documents with tables spanning pages, mixed layouts
- **Speed:** ~3-10s (network round-trip + server-side AI processing)
- **Cost:** LlamaParse API (free tier available)
- **Requires:** `OCR_LLAMA_CLOUD_API_KEY` in `.env`

### `ocr_only` — Scanned document OCR (LlamaParse)

```json
{"file_path": "invoices/scanned-invoice.pdf", "strategy": "ocr_only"}
```

- Calls **LlamaParse cloud API** — treats pages as images and reads text via OCR
- Handles photographed documents, old scans, faxed invoices
- **Best for:** Scanned paper documents, photos of invoices, faxes
- **Speed:** ~3-10s (network round-trip + server-side AI processing)
- **Cost:** LlamaParse API (free tier available)
- **Requires:** `OCR_LLAMA_CLOUD_API_KEY` in `.env`

### Which strategy should I use?

| Document type | Strategy | Why |
|---|---|---|
| Digital PDF (email attachment, downloaded) | `fast` | Text layer exists, no AI needed |
| Multi-page invoice with complex tables | `hi_res` | AI understands layout structure |
| Scanned paper document | `ocr_only` | No text layer, needs OCR |
| Not sure | `fast` first | Try fast, if results are poor retry with `hi_res` |

## Multi-Pass Extraction

The engine runs up to 4 passes, exiting early when quality is good enough:

| Pass | What it does | When it runs |
|---|---|---|
| **1** | Gemini Pro, standard prompt | Always |
| **2** | Gemini Pro, chain-of-thought + format hints | Score < threshold or missing critical fields |
| **3** | Per-field re-extraction with focused prompts (parallel) | Specific fields still missing/invalid |
| **4** | Cross-field math validation (subtotal + tax = total) | Always (cheap, deterministic) |

Most clean invoices complete in Pass 1.

## Quality Scoring

Score starts at 100 and deducts penalties:

| Missing Field | Penalty |
|---|---|
| `total_amount` | -30 |
| `currency` | -25 |
| `vendor_name` | -20 |
| All dates | -15 |
| `invoice_number` | -5 |
| Amount inconsistency | -10 |
| Negative amounts | -5 each |

Threshold default: **70**. Below this, the engine runs additional passes.

## Structured Logging

All logs are JSON with high-cardinality fields for debugging:

```json
{
  "timestamp": "2026-03-30T12:00:01.456Z",
  "level": "INFO",
  "service": "ocr-service",
  "request_id": "a1b2c3d4",
  "trace_id": "xyz789",
  "user_id": "user-456",
  "endpoint": "/parse-and-extract",
  "file_path": "invoices/doc.pdf",
  "strategy": "fast",
  "page_count": 1,
  "passes_used": 1,
  "quality_score": 95,
  "duration_ms": 2340
}
```

**Tail sampling** reduces log volume while keeping what matters:
- 100% of errors and 5xx responses
- 100% of slow requests (above p99 threshold)
- 100% of VIP user requests
- 5% random sample of everything else

## Project Structure

```
src/
├── main.py                          # FastAPI entry point + middleware
├── config.py                        # Pydantic Settings (OCR_ env vars)
├── request_context.py               # Per-request wide event context
├── logging_config.py                # Structured JSON logging + buffering
├── tail_sampling.py                 # Tail sampling decision engine
├── parsing/
│   ├── unstructured_parser.py       # Unstructured partition_pdf (fast strategy)
│   └── llamaparse_parser.py         # LlamaParse cloud API (hi_res/ocr_only)
├── extraction/
│   ├── engine.py                    # Multi-pass extraction engine
│   ├── models.py                    # Pydantic schemas (InvoiceExtraction, LineItem, etc.)
│   ├── quality.py                   # Quality scoring + confidence-weighted merging
│   └── math_validation.py           # Cross-field math fixes (Pass 4)
├── prompts/
│   ├── base.py                      # Prompt content (role, rules, examples, CoT)
│   ├── components.py                # PromptComponents dataclass
│   ├── factory.py                   # create_invoice_prompt() assembler
│   ├── field_specific.py            # Per-field re-extraction prompts (Pass 3)
│   └── format_detection.py          # European/US/GST format detection
└── adapters/
    ├── storage.py                   # Supabase Storage download client
    └── llm_providers.py             # Gemini client initialization
```
