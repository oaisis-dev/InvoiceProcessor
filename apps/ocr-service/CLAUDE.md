# CLAUDE.md

## Project

OCR Service — AI-powered document parsing and structured invoice extraction.

Combines:
- **Unstructured** for fast local PDF text extraction
- **LlamaParse** for AI-powered parsing of complex/scanned documents
- **Gemini Pro** for structured extraction (native JSON schema output)
- **Midday-pattern** composable prompts, multi-pass extraction, quality scoring

Called by the Invoice Processor as an HTTP service. No Pub/Sub — synchronous request/response.

## Architecture

```
POST /parse-and-extract
  → Layer 1: Parsing (tiered by strategy)
    → fast     → Unstructured (local, ~200ms)
    → hi_res   → LlamaParse cloud API (complex layouts/tables)
    → ocr_only → LlamaParse cloud API (scanned documents)
  → Layer 2: Gemini Pro structured extraction (JSON schema output)
    → Pass 1: Standard prompt (exits early if quality >= 70)
    → Pass 2: Chain-of-thought + format hints
    → Pass 3: Field-specific re-extraction (parallel)
    → Pass 4: Cross-field math validation
  → Response: extraction + quality score
```

## Parsing Strategies

| Strategy | Parser | Runs | Best for |
|---|---|---|---|
| `fast` | Unstructured (local) | ~200ms-2s | Digital PDFs with text layer |
| `hi_res` | LlamaParse (cloud API) | ~3-10s | Complex layouts, nested tables |
| `ocr_only` | LlamaParse (cloud API) | ~3-10s | Scanned/photographed documents |

Sample requests:
```bash
# Fast — digital PDF
curl -X POST http://localhost:8080/parse-and-extract \
  -H "Content-Type: application/json" \
  -d '{"file_path": "invoices/digital.pdf", "strategy": "fast"}'

# Hi-res — complex document
curl -X POST http://localhost:8080/parse-and-extract \
  -H "Content-Type: application/json" \
  -d '{"file_path": "invoices/complex.pdf", "strategy": "hi_res"}'

# OCR — scanned document
curl -X POST http://localhost:8080/parse-and-extract \
  -H "Content-Type: application/json" \
  -d '{"file_path": "invoices/scanned.pdf", "strategy": "ocr_only"}'
```

## Commands

- Lint: `ruff check src/ tests/`
- Type check: `mypy src/`
- Tests: `python -m pytest tests/ -v --tb=short`
- Run: `python3.12 -m uvicorn src.main:app --reload`

## Style

- Python 3.12+, FastAPI, Pydantic v2
- Ruff: line length 100, select E/F/I/W/UP
- mypy: ignore_missing_imports = true
- pytest with asyncio_mode = auto
- Structured JSON logging via `src/logging_config.py`, not print
- Env vars prefixed with `OCR_`
