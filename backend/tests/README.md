# Backend Test Harness Notes

This suite is designed to run offline and deterministically.

## Principles

- Do not hit live external services in unit tests.
- Mock Gemini/Vision/DL API boundaries in test modules.
- Keep fixture data stable and local so results are repeatable.

## Fixtures

- Shared fixtures live in `/Users/yawbt/.codex/worktrees/d1bf/InvoiceProcessor/backend/tests/conftest.py`.
- `sample_invoice_raw_text`: deterministic OCR-like invoice text.
- `sample_invoice_payload`: deterministic structured invoice payload.
- `sample_dl_invoice_request`: deterministic API-ready invoice payload.

## Mocking Strategy

- `tests/test_invoice_parser.py` patches `gemini.genai.GenerativeModel`.
- `tests/test_dl_api_client.py` patches `get_token` and `requests.post`.
- `tests/test_processor.py` patches OCR/LLM/DB/file I/O and mapping entry points.
- `tests/test_scheduler.py` patches `scheduler.jobs.mail` and `process_invoice_file`.

## Running Tests

- Targeted stabilization scope:
  - `python3 -m pytest tests/test_invoice_parser.py -v --tb=short`
  - `python3 -m pytest tests/test_dl_api_client.py -v --tb=short`
  - `python3 -m pytest tests/test_processor.py -v --tb=short`
  - `python3 -m pytest tests/test_scheduler.py -v --tb=short`
- Full backend suite:
  - `python3 -m pytest tests/ -v --tb=short`
