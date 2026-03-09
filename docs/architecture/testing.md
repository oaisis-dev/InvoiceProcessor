# Testing & Quality Assurance

## Overview

Invoice Intelligence follows a **deterministic, zero-live-API testing philosophy**. Every test runs without network access, without external credentials, and without touching any live service. External dependencies -- Gemini LLM, Cloud Vision OCR, Google Cloud Storage, Supabase, Pub/Sub, IMAP -- are mocked or stubbed at the adapter boundary, not deep inside the code.

The testing strategy prioritises:

1. **Fast feedback** -- Unit tests complete in seconds. CI runs the full suite on every push and PR.
2. **Determinism** -- Tests never flake due to network, API quotas, or data state. Every assertion is repeatable.
3. **Port/adapter boundary mocking** -- Stubs implement the same port protocols (structural typing) as real adapters, so tests validate business logic without coupling to infrastructure.
4. **Defence in depth** -- Unit tests cover individual steps and utilities; integration tests exercise the full HTTP-to-pipeline flow; frontend tests cover API routes, component rendering, and accessibility; E2E smoke tests validate deployed environments.

### Tools

| Layer | Tool | Version | Purpose |
|-------|------|---------|---------|
| Backend unit/integration | pytest + pytest-asyncio | Python 3.12 | Async test execution, fixtures, parametrize |
| Backend linting | Ruff | -- | Lint + import sorting (E, F, I, W, UP rule sets) |
| Backend type checking | mypy | -- | Static type analysis with strict warnings |
| Frontend unit | Vitest + React Testing Library | Vitest 4.x | Component and API route testing in jsdom |
| Frontend component | @testing-library/react | 16.x | DOM queries, user event simulation |
| Frontend accessibility | jest-axe | 10.x | Automated a11y violation scanning |
| Frontend E2E | Playwright | 1.58.x | Browser-based smoke tests (Chromium) |
| Frontend linting | ESLint | 9.x | Next.js lint rules |
| Frontend type checking | TypeScript | 5.x | `tsc --noEmit` strict check |
| CI | GitHub Actions | -- | Parallel frontend + backend jobs on every push/PR |

---

## Test Architecture

### Directory Structure

```
workers/
├── tests/
│   ├── conftest.py              # Shared stub providers and fixtures
│   ├── unit/                    # Pure unit tests (no I/O, no HTTP)
│   │   ├── test_orchestrator.py
│   │   ├── test_ocr_step.py
│   │   ├── test_extract_step.py
│   │   ├── test_verify_document_step.py
│   │   ├── test_duplicate_check_step.py
│   │   ├── test_validate_step.py
│   │   ├── test_repair_pricing_step.py
│   │   ├── test_classify_step.py
│   │   ├── test_rotate_pdf_step.py
│   │   ├── test_invoice_repo.py
│   │   ├── test_line_item_repo.py
│   │   ├── test_processing_job_repo.py
│   │   ├── test_email_ingestion_repo.py
│   │   ├── test_vendor_rule_repo.py
│   │   ├── test_gemini_llm.py
│   │   ├── test_vision_ocr.py
│   │   ├── test_gcs_storage.py
│   │   ├── test_pubsub_handler.py
│   │   ├── test_pubsub_publisher.py
│   │   ├── test_imap_email.py
│   │   ├── test_email_intake.py
│   │   ├── test_json_parsing.py
│   │   ├── test_currency_utils.py
│   │   ├── test_progress.py
│   │   ├── test_retry.py
│   │   ├── test_account_mapper.py
│   │   ├── test_sysco_parser.py
│   │   └── test_pipeline_non_invoice_flow.py
│   └── integration/
│       └── test_pipeline_e2e.py  # Full HTTP → pipeline → status flow
├── scripts/                     # Manual/exploratory test scripts (not run in CI)
│   ├── test_e2e_pipeline.py
│   ├── test_email_intake.py
│   ├── test_emulator_e2e.py
│   ├── test_gcs_vision.py
│   ├── test_gemini.py
│   ├── test_pubsub.py
│   └── test_supabase.py
└── pyproject.toml               # pytest configuration

frontend/
├── vitest.config.ts             # Vitest config (jsdom, setup file, globals)
├── playwright.config.ts         # Playwright E2E config
├── src/
│   ├── test/
│   │   └── setup.ts             # Global mocks: Clerk, Next.js, jsdom polyfills
│   ├── app/
│   │   ├── (auth)/
│   │   │   ├── layout.test.tsx
│   │   │   └── sign-in/page.test.tsx
│   │   ├── (dashboard)/
│   │   │   ├── page.test.tsx
│   │   │   ├── page.a11y.test.tsx
│   │   │   ├── invoices/[id]/page.test.tsx
│   │   │   ├── invoices/invoices-table.test.tsx
│   │   │   ├── invoices/page.test.tsx
│   │   │   ├── settings/page.test.tsx
│   │   │   ├── settings/settings-form.test.tsx
│   │   │   ├── settings/settings-nav.test.tsx
│   │   │   ├── settings/vendor-rules/page.test.tsx
│   │   │   ├── settings/vendor-rules/vendor-rules-client.a11y.test.tsx
│   │   │   └── upload/page.test.tsx
│   │   └── api/invoices/[id]/
│   │       ├── route.test.ts
│   │       ├── history/route.test.ts
│   │       └── status/route.test.ts
│   ├── components/
│   │   ├── app-sidebar.test.tsx
│   │   ├── app-header.test.tsx
│   │   ├── empty-state.test.tsx
│   │   ├── invoice-actions-bar.test.tsx
│   │   ├── invoice-history-timeline.test.tsx
│   │   ├── pagination.test.tsx
│   │   ├── source-badge.test.tsx
│   │   └── ui/
│   │       ├── confidence-badge.test.tsx
│   │       ├── glass-card.test.tsx
│   │       └── status-badge.test.tsx
│   └── lib/
│       ├── api-client.test.ts
│       ├── authz.test.ts
│       ├── format.test.ts
│       ├── translate-error.test.ts
│       ├── export/
│       │   ├── generate-xlsx.test.ts
│       │   └── generate-category-xlsx.test.ts
│       ├── queries/
│       │   ├── invoices.test.ts
│       │   └── processing-history.test.ts
│       └── settings/
│           └── export-routing.test.ts
└── e2e/
    └── smoke.spec.ts            # Playwright smoke tests
```

### Naming Conventions

| Convention | Rule |
|-----------|------|
| Backend test files | `test_<module>.py` in `workers/tests/unit/` or `workers/tests/integration/` |
| Frontend test files | `<module>.test.ts` or `<component>.test.tsx` co-located with source |
| Frontend a11y tests | `<component>.a11y.test.tsx` (accessibility-specific) |
| Frontend E2E | `<name>.spec.ts` in `frontend/e2e/` |
| Test classes | `Test<Feature>` (e.g., `TestOcrStep`, `TestValidateStep`) |
| Test methods | `test_<behaviour_under_test>` (e.g., `test_should_run_false_when_already_validated`) |
| Helper functions | `_make_<entity>()` factory pattern (e.g., `_make_invoice()`, `_make_deps()`) |

---

## Backend Testing

### pytest Configuration

Defined in `/Users/oaisis-admin/ii-codebase/workers/pyproject.toml`:

```toml
[tool.pytest.ini_options]
asyncio_mode = "auto"
testpaths = ["tests"]
```

Key settings:
- **`asyncio_mode = "auto"`** -- All async test functions are automatically detected and run with pytest-asyncio. No need for `@pytest.mark.asyncio` on individual tests (though many tests include it explicitly for clarity).
- **`testpaths = ["tests"]`** -- Only the `tests/` directory is scanned. Scripts in `workers/scripts/test_*.py` are exploratory/manual and are excluded from CI.

### Test Categories

#### Unit Tests (`tests/unit/`)

Pure logic tests. Every external dependency is mocked via `unittest.mock.MagicMock` or `AsyncMock`. No network, no database, no file system I/O.

**Coverage by module:**

| Module | Test File | Tests | What It Covers |
|--------|-----------|-------|----------------|
| Pipeline orchestrator | `test_orchestrator.py` | 10 | Success flow, terminal status skip, lock acquisition, error handling (validation/retryable/unexpected), stale lock release, step timeout |
| OCR step | `test_ocr_step.py` | 4 | should_run logic, text storage, in-memory record update |
| Extract step | `test_extract_step.py` | ~30 | should_run, DB persistence, date normalisation (12 formats), line item normalisation, currency parsing, cross-check pricing, extraction confidence, pound-sign unit migration |
| Verify document step | `test_verify_document_step.py` | 13 | Invoice vs non-invoice detection (menu, packing slip, purchase order, credit memo), confidence thresholds, heuristic fallback, backward compatibility |
| Duplicate check step | `test_duplicate_check_step.py` | 14 | No-duplicate flow, suspected duplicate flow, group creation/joining, advisory lock acquire/release, lock key determinism and case-insensitivity |
| Validate step | `test_validate_step.py` | ~30 | Missing field warnings, total mismatch detection, floating-point tolerance, tax/freight/shipping/discount handling, price-shift detection, unpriced item flagging |
| Repair pricing step | `test_repair_pricing_step.py` | 9 | should_run conditions, LLM repair call, mismatch resolution, recommendation preservation, item normalisation |
| Classify step | `test_classify_step.py` | 8 | should_run, classification persistence, account mapping, fallback item codes, empty items, tax_amount preservation |
| Rotate PDF step | `test_rotate_pdf_step.py` | 4 | should_run, no-rotation flow, rotation flow (in-memory only), metadata persistence |
| Non-invoice flow | `test_pipeline_non_invoice_flow.py` | 8 | End-to-end step skip tracing for menus, packing slips, low-confidence docs, heuristic fallback, normal invoice flow |
| Invoice repository | `test_invoice_repo.py` | 15 | Insert, get_by_id, update_status, store_raw_text, duplicate fields, find_duplicates, advisory lock, LIKE escaping |
| Line item repository | `test_line_item_repo.py` | 5 | bulk_upsert via RPC, has_classified_items, get_by_invoice_id with type coercion |
| Processing job repository | `test_processing_job_repo.py` | 6 | Lock acquire/release, stage update, complete, fail, stale lock release |
| Email ingestion repo | `test_email_ingestion_repo.py` | 6 | message_id_exists, create_ingestion, update_status, create_attachment, update_attachment_status |
| Vendor rule repository | `test_vendor_rule_repo.py` | 8 | get_category_overrides, get_account_mapping, null/empty handling, query filter verification |
| Gemini LLM adapter | `test_gemini_llm.py` | 9 | Test mode stubs (no API calls), extraction/classification determinism, canonical key structure, client not created in test mode |
| Vision OCR adapter | `test_vision_ocr.py` | 6 | Grid algorithm (row/column grouping, tolerance, confidence averaging, empty response) |
| GCS storage adapter | `test_gcs_storage.py` | 4 | Download/upload with mocked GCS client, error wrapping to ProviderError |
| Pub/Sub handler | `test_pubsub_handler.py` | 6 | Health endpoint, valid/invalid messages, retryable vs permanent error HTTP codes |
| Pub/Sub publisher | `test_pubsub_publisher.py` | 2 | Message publishing, JSON encoding |
| IMAP email client | `test_imap_email.py` | 5 | PDF extraction from MIME, non-PDF skip, multiple attachments, mixed types |
| Email intake worker | `test_email_intake.py` | 8 | No-email flow, single/multiple attachments, duplicate email/hash skip, upload failure, partial failure, disconnect on error |
| JSON parsing | `test_json_parsing.py` | 8 | Code block extraction, triple-quote, raw JSON, trailing commas (json5), nested structures, invalid input |
| Currency utilities | `test_currency_utils.py` | ~30 | Multi-currency symbol stripping (USD/EUR/GBP/JPY/INR), EU/US number normalisation, parse_amount, parse_amount_or_zero, parse_currency with parametrize |
| Retry utilities | `test_retry.py` | 4 | with_timeout success/failure, adapter_retry with ProviderError, non-retryable error propagation |
| Progress tracker | `test_progress.py` | 4 | Advance, accumulation, cap at 100, complete |
| Account mapper | `test_account_mapper.py` | 6 | Mapping application, no rules, partial match, missing category |
| Sysco parser | `test_sysco_parser.py` | 5 | Line parsing, multiple lines, T/WT override, empty text, no matches |

#### Integration Tests (`tests/integration/`)

**`test_pipeline_e2e.py`** exercises the full flow from HTTP POST through the real FastAPI app, through real pipeline wiring, to status transitions. External services are mocked at the adapter boundary (not at the step level).

Key test scenarios:

```python
class TestFullPipelineE2E:
    test_happy_path_all_steps_run          # HTTP POST → all 5 steps → ready_for_review
    test_terminal_status_skips_processing  # Already approved → no processing
    test_lock_not_acquired_skips           # Another worker processing → skip
    test_validation_warnings_dont_halt     # Empty line items → pipeline completes
    test_retryable_error_returns_500       # Provider error → 500 for Pub/Sub retry
    test_missing_invoice_returns_200       # Not found → 200 (permanent, no retry)
    test_pdf_rotation_keeps_original       # Rotated in-memory, GCS untouched
    test_idempotent_skips_completed_steps  # Partially done → skips rotation+OCR
```

There is also a **`TestPipelineStageNames`** guard test that ensures every pipeline step's `stage_name` matches the database `CHECK` constraint. This prevents runtime crashes from DB constraint violations that unit tests (with mocked repos) would miss.

---

## Fixtures & Test Utilities

### Shared Fixtures (`tests/conftest.py`)

The conftest provides five stub providers and two domain object fixtures:

```python
# Stub providers (implement port protocols via structural typing)

class StubOcrProvider:
    """Returns deterministic OCR results. Tracks call_count."""
    async def extract_text(self, pdf_bytes: bytes) -> OcrResult

class StubLlmExtractor:
    """Returns deterministic extraction results (TEST-001, Test Vendor)."""
    async def extract_invoice_data(self, raw_text: str) -> ExtractionResult

class StubLlmClassifier:
    """Returns COS-OTHER for all items."""
    async def classify_items(self, items: list[dict]) -> dict[str, str]

class StubFileStorage:
    """In-memory dict-based file storage."""
    async def download(self, path: str) -> bytes
    async def upload(self, path: str, data: bytes, content_type: str) -> str

class StubMessagePublisher:
    """Captures published PubSubMessage objects in a list."""
    async def publish(self, message: PubSubMessage) -> str

# Domain fixtures
@pytest.fixture
def sample_invoice() -> InvoiceRecord    # Standard queued invoice
@pytest.fixture
def sample_line_items() -> list[LineItem] # Two sample items
```

### Factory Pattern (`_make_*` helpers)

Every test file defines local `_make_invoice()` and `_make_deps()` factory functions with sensible defaults and `**overrides` support. This pattern enables concise, readable test setup:

```python
def _make_invoice(**overrides: object) -> InvoiceRecord:
    defaults = {
        "id": "inv-001",
        "org_id": "org-001",
        "status": InvoiceStatus.processing,
        "source": Source.web_upload,
        "original_filename": "test.pdf",
        "stored_path": "invoices/inv-001/test.pdf",
    }
    defaults.update(overrides)
    return InvoiceRecord(**defaults)
```

This allows tests to express only the fields relevant to the scenario:

```python
invoice = _make_invoice(raw_text=None)            # OCR not yet run
invoice = _make_invoice(status=InvoiceStatus.approved)  # Terminal state
invoice = _make_invoice(is_non_invoice=True)      # Non-invoice document
```

### Dependency Tuples

Steps with multiple dependencies return them as typed tuples:

```python
def _make_deps() -> tuple[AsyncMock, MagicMock, MagicMock]:
    extractor = AsyncMock()
    invoice_repo = MagicMock()
    line_item_repo = MagicMock()
    return extractor, invoice_repo, line_item_repo
```

---

## Mocking Strategy

### Principle: Mock at the Port Boundary

The codebase uses a **ports and adapters** (hexagonal) architecture. Tests mock at the port interface -- never deeper. This means:

- Pipeline steps receive their dependencies (OCR provider, LLM extractor, repositories) via constructor injection
- Tests pass `MagicMock` or `AsyncMock` instances that match the port protocol
- Real adapter code (Gemini API calls, Vision API calls, Supabase queries) is never executed in tests

### External Service Mocking

| Service | Port Interface | Mock Strategy |
|---------|---------------|---------------|
| **Gemini LLM** | `LlmExtractor`, `LlmClassifier` | `AsyncMock` in unit tests. `GeminiLlmExtractor(test_mode=True)` in integration tests -- uses built-in `_stub_extraction()` / `_stub_classification()` functions that return deterministic data without creating a `genai.Client` |
| **Cloud Vision OCR** | `OcrProvider` | `AsyncMock` returning `OcrResult(raw_text="...", page_count=1, confidence=0.95)`. Grid algorithm tested separately with mock word/response builders |
| **Google Cloud Storage** | `FileStorage` | `AsyncMock` or `StubFileStorage` (in-memory dict). Download returns `b"%PDF-1.4 stub"`, upload returns the path |
| **Supabase** | Repository classes (`InvoiceRepository`, etc.) | `MagicMock` with chained builder pattern: `db.client.table().select().eq().execute()`. Each test configures the exact chain it needs |
| **Pub/Sub** | `MessagePublisher` | `StubMessagePublisher` captures messages in a list, or `AsyncMock` for verifying publish calls |
| **IMAP Email** | `EmailClient` | `MagicMock` with sync methods (`connect`, `disconnect`, `fetch_invoice_emails`, `mark_as_read`) |
| **PyMuPDF (PDF rotation)** | `auto_rotate` function | `@patch("src.pipeline.steps.rotate_pdf.auto_rotate")` returning `(bytes, bool)` tuples |

### Test Mode in Adapters

The Gemini LLM adapters support a `test_mode=True` flag:

```python
extractor = GeminiLlmExtractor(api_key="fake-key", test_mode=True)
# Returns _stub_extraction() -- no API call, no client creation
# _client is None, so no real key needed

classifier = GeminiLlmClassifier(api_key="fake-key", test_mode=True)
# Returns COS-OTHER for all items via _stub_classification()
```

This is used in integration tests to exercise the real pipeline wiring without touching Gemini.

### HTTP Testing

The Pub/Sub handler (`/process` endpoint) and integration tests use `httpx.AsyncClient` with `ASGITransport`:

```python
from src.main import app

app.state.pipeline = mock_pipeline
transport = httpx.ASGITransport(app=app)
client = httpx.AsyncClient(transport=transport, base_url="http://test")

response = await client.post("/process", json=envelope)
```

This tests the real FastAPI routing, middleware, and request/response handling without a running server.

---

## Frontend Testing

### Vitest Configuration

Defined in `/Users/oaisis-admin/ii-codebase/frontend/vitest.config.ts`:

```typescript
export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    globals: true,
    css: true,
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    testTimeout: 15_000,
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
});
```

- **jsdom** environment simulates a browser DOM
- **Global imports** (`describe`, `it`, `expect`, `vi`) are available without importing
- **CSS processing** is enabled so component styles don't break tests
- **15-second timeout** accommodates async Server Components

### Global Test Setup (`src/test/setup.ts`)

Every frontend test automatically gets:

1. **`@testing-library/jest-dom/vitest`** matchers (e.g., `toBeInTheDocument()`, `toHaveAttribute()`)
2. **Next.js mocks** -- `next/navigation` (useRouter, usePathname, etc.) and `next/link` (renders as `<a>`)
3. **Clerk mocks** -- Both client (`@clerk/nextjs`) and server (`@clerk/nextjs/server`) hooks return deterministic test user data (`test_user_id`, `test@example.com`)
4. **`server-only` mock** -- Prevents server-only import errors in jsdom
5. **jsdom polyfills** -- `IntersectionObserver`, pointer capture, `scrollIntoView` for Radix UI and motion components

### Test Patterns

**Component tests** use React Testing Library:

```tsx
import { render, screen } from "@testing-library/react";

function renderSidebar(pathname = "/") {
  vi.mocked(usePathname).mockReturnValue(pathname);
  return render(
    <SidebarProvider defaultOpen>
      <AppSidebar />
    </SidebarProvider>
  );
}

it("marks Dashboard as active when on root path", () => {
  renderSidebar("/");
  const button = screen.getByText("Dashboard").closest("[data-sidebar='menu-button']");
  expect(button).toHaveAttribute("data-active", "true");
});
```

**API route tests** mock auth and database at the module level:

```typescript
vi.mock("@/lib/authz", () => ({
  requireAuthContext: vi.fn(),
  assertRole: vi.fn(),
  assertLocationAccess: vi.fn(),
}));

const response = await PUT(request, { params: Promise.resolve({ id: "inv-1" }) });
expect(response.status).toBe(200);
```

**Accessibility tests** use jest-axe:

```tsx
import { axe, toHaveNoViolations } from "jest-axe";
expect.extend(toHaveNoViolations);

const { container } = render(await DashboardPage());
const results = await axe(container, {
  rules: { "color-contrast": { enabled: false } },  // jsdom limitation
});
expect(results).toHaveNoViolations();
```

### Playwright E2E

Defined in `/Users/oaisis-admin/ii-codebase/frontend/playwright.config.ts`. Smoke tests require:

1. `E2E_ENABLE_SMOKE=1` environment variable
2. Valid Clerk publishable key
3. Authenticated browser state (`PLAYWRIGHT_STORAGE_STATE`)

Smoke tests cover:
- Dashboard load and stats visibility
- Invoices table navigation to review page
- Invoice review actions availability
- Vendor rules CRUD interactions

These are **opt-in** and not part of the standard CI pipeline.

---

## Pipeline Step Testing

Each of the 8 pipeline steps has dedicated unit tests following the same structure:

### Step Testing Pattern

1. **`should_run` tests** -- Verify the step correctly identifies when to run vs skip:
   - `test_should_run_true_when_<precondition_not_met>`
   - `test_should_run_false_when_<already_done>`
   - `test_should_run_false_when_<non_invoice>` (where applicable)

2. **`execute` tests** -- Verify the core logic:
   - Happy path: correct data transformation and persistence
   - Edge cases: null/empty inputs, malformed data
   - DB interactions: correct repo methods called with correct arguments
   - In-memory record: returned `InvoiceRecord` has updated fields

3. **Error path tests** -- Verify error handling:
   - Missing prerequisites (e.g., no raw_text for extract step)
   - Provider failures
   - Validation edge cases

### Per-Step Test Summary

| Step | stage_name | Key Scenarios Tested |
|------|-----------|---------------------|
| 1. Rotate PDF | `rotate_pdf` | No rotation (original preserved), rotation (in-memory only, GCS untouched), metadata persistence |
| 2. OCR | `ocr` | Text extraction and DB storage, confidence scores, in-memory record update |
| 3. Extract | `extraction` | Structured data persistence, date normalisation (12+ formats), currency parsing ($, EUR, GBP, etc.), line item normalisation (alias mapping, type coercion), cross-check pricing (missing/swapped/inconsistent prices), blank description filtering, extraction confidence cross-validation |
| 4. Verify Document | `verification` | Invoice vs non-invoice detection by LLM type (menu, packing slip, purchase order, credit memo), confidence threshold, heuristic fallback (all fields missing), backward compatibility (no document_type field), case-insensitive type matching |
| 5. Duplicate Check | `duplicate_check` | No-duplicate flow, suspected duplicate with group creation/joining, advisory lock acquire/release (including on error), lock key determinism and case-insensitivity, JS-safe integer range |
| 6. Validate | `validation` | Missing field warnings (soft, not blocking), total mismatch detection with penny tolerance, per-line tax inclusion, header-level tax/freight/shipping/discount fallback, price-shift detection with unpriced items, combined formula validation |
| 7. Repair Pricing | `repair_pricing` | Conditional execution (only on price_shift), LLM repair call, mismatch resolution/preservation, recommendation cleanup, item normalisation, no-line-items early return |
| 8. Classify | `classification` | LLM classification, account mapping application, fallback item codes (ITEM-N), empty items skip, tax_amount preservation through bulk_upsert |

---

## Test Data

### Invoice Factories

All test files use local `_make_invoice()` factories with sensible defaults representing a standard queued/processing invoice. Each factory supports `**overrides` for scenario-specific customisation.

### No External Test Fixtures

There are no test invoice PDFs, JSON fixture files, or database dumps. All test data is constructed inline via factories and mock return values. This keeps tests self-contained and eliminates fixture management overhead.

### LLM Stubs

The `_stub_extraction()` and `_stub_classification()` functions in the Gemini adapter provide deterministic "golden" responses:

- Extraction stub: `TEST-001` invoice from `Test Vendor`, one line item, `$0.00` total
- Classification stub: `COS-OTHER` for all items

### Realistic Scenarios

Several tests encode real-world scenarios discovered in production:

- **PEPPER JALAPENO scenario** (extract step): pound-sign unit + swapped pricing from Gemini
- **ONION ICELESS scenario** (validate step): unpriced item causing price-row misalignment
- **Twin Peaks/Staples scenario** (validate step): freight bridging the gap between line items and invoice total
- **Sysco parser** (sysco_parser): Real Sysco invoice line format with T/WT overrides

---

## QA Gates

### Definition of Done (from EXECUTION_PLAYBOOK)

An issue is done only when:
1. Code implemented and linked to the issue
2. Required tests passed with exact commands logged
3. Required docs updated
4. PR created and reviewed
5. Verifier pass completed (different actor than implementer)
6. Evidence comment posted
7. Human reviewer moves issue to Done

### Required Commands

**Backend (run in `workers/`):**

```bash
ruff check src/ tests/       # Lint check
mypy src/                     # Type check
python -m pytest tests/ -v --tb=short  # Run all tests
```

**Frontend (run in `frontend/`):**

```bash
npm run lint                  # ESLint
npx tsc --noEmit             # TypeScript type check
npm test                      # Vitest unit tests
npm run build                 # Build verification
npm run perf:budget           # Performance budget check
```

### Deterministic Tests Rule

From EXECUTION_PLAYBOOK Section 5:

> Unit tests must not call external services (Gemini, Vision OCR, or any SaaS APIs). Stub or mock at the module boundary. Tests should pass without external credentials or network access.

This is enforced architecturally:
- Gemini adapters have `test_mode=True` that returns stubs without creating API clients
- All adapter constructors accept mocked dependencies
- The conftest provides stub implementations of every port

---

## CI Test Pipeline

### GitHub Actions Workflow

Defined in `/Users/oaisis-admin/ii-codebase/.github/workflows/ci.yml`. Two parallel jobs run on every push to `main` and every pull request:

```
CI
├── frontend (Next.js)         # Ubuntu, Node.js 22
│   ├── npm ci
│   ├── npm run lint           # ESLint
│   ├── npx tsc --noEmit      # Type check
│   ├── npm test               # Vitest
│   ├── npm run build          # Next.js build
│   └── npm run perf:budget    # Bundle size check
│
└── workers (Python 3.12)      # Ubuntu, Python 3.12
    ├── pip install -r requirements.txt
    ├── ruff check src/ tests/ # Lint
    ├── mypy src/              # Type check
    └── python -m pytest tests/ -v --tb=short  # Tests
```

### Key CI Characteristics

- **Parallel execution** -- Frontend and backend jobs run simultaneously
- **Caching** -- npm and pip dependencies are cached between runs
- **No coverage reporting** -- Tests are pass/fail only (no coverage threshold currently enforced)
- **No E2E in CI** -- Playwright smoke tests are opt-in (`E2E_ENABLE_SMOKE=1`) and not part of standard CI
- **Build verification** -- Frontend must successfully build with placeholder environment variables
- **Performance budget** -- Frontend bundle size is checked against configured thresholds

### Environment Variables in CI

The frontend build step uses placeholder values for required environment variables:

```yaml
env:
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: pk_test_Y2xlcmsuZXhhbXBsZS5jb20k
  NEXT_PUBLIC_SUPABASE_URL: https://placeholder.supabase.co
  NEXT_PUBLIC_SUPABASE_ANON_KEY: placeholder
```

Backend tests require no environment variables -- all external services are mocked.

---

## Running Tests Locally

### Backend

```bash
cd workers

# Create and activate virtual environment
python3.12 -m venv .venv
source .venv/bin/activate

# Install dependencies
pip install -r requirements.txt

# Run all tests
python -m pytest tests/ -v --tb=short

# Run a single test file
python -m pytest tests/unit/test_extract_step.py -v

# Run a single test class
python -m pytest tests/unit/test_extract_step.py::TestNormaliseLineItem -v

# Run a single test method
python -m pytest tests/unit/test_extract_step.py::TestExtractStep::test_stores_extraction_results_in_db -v

# Run with keyword filter
python -m pytest tests/ -k "pricing" -v

# Lint check
ruff check src/ tests/

# Type check
mypy src/
```

### Frontend

```bash
cd frontend

# Install dependencies
npm ci

# Run all tests
npm test

# Run tests in watch mode
npm run test:watch

# Lint
npm run lint

# Type check
npx tsc --noEmit

# Run E2E smoke tests (requires setup)
E2E_ENABLE_SMOKE=1 npm run test:e2e:smoke
```

### Common Issues

| Issue | Cause | Fix |
|-------|-------|-----|
| `ModuleNotFoundError: No module named 'src'` | Not running from `workers/` directory | `cd workers` before running pytest, or use `python -m pytest` |
| `asyncio_mode` warning | Missing pytest-asyncio | `pip install pytest-asyncio` |
| Frontend tests timeout | Server Components in jsdom take longer | Tests have 15s timeout; if still failing, check for unresolved promises |
| `IntersectionObserver is not defined` | Missing jsdom polyfill | Verify `src/test/setup.ts` is loaded (check `vitest.config.ts` setupFiles) |
| Clerk-related errors in tests | Missing global mock | Ensure `@clerk/nextjs` is mocked in setup.ts or the test file |
| `server-only` import error | Next.js server-only guard in jsdom | Already handled by `vi.mock("server-only", () => ({}))` in setup.ts |
| E2E tests skip immediately | `E2E_ENABLE_SMOKE` not set | Set `E2E_ENABLE_SMOKE=1` and provide valid Clerk credentials + storage state |

---

## Key Design Decisions

### 1. Structural Typing Over Formal Interfaces

Python port protocols use structural typing. Test stubs (in `conftest.py`) don't inherit from abstract base classes -- they just implement the same method signatures. This keeps stubs lightweight and avoids coupling to implementation details.

### 2. Test Mode in Adapters

The Gemini LLM adapters include a built-in `test_mode=True` path that returns deterministic stubs. This enables integration tests to use the real adapter class (testing wiring, constructor logic, etc.) without requiring API keys or network access. The `_client` attribute is `None` in test mode, guaranteeing no accidental API calls.

### 3. Soft Validation Over Hard Failures

The validate step produces recommendations (warnings) rather than raising exceptions. Tests verify that missing fields, total mismatches, and price shifts generate the correct recommendation objects without halting the pipeline. This mirrors the production behaviour where invoices always reach `ready_for_review` status.

### 4. Pipeline Stage Name Guard

`TestPipelineStageNames` in the integration test suite validates that every step's `stage_name` is in the database `CHECK` constraint allowlist. This catches a class of bug that unit tests (with mocked repositories) would miss -- a new step with an unregistered stage name would cause a runtime DB error.

### 5. Factory Pattern Over Shared Fixtures

Each test file defines its own `_make_invoice()` and `_make_deps()` helpers rather than sharing fixtures across files. This trades minor code duplication for test independence -- changing a shared fixture cannot break unrelated tests.

### 6. No Coverage Thresholds (Yet)

The CI pipeline does not enforce coverage minimums. The team prioritises meaningful tests over coverage percentages. Future work may add coverage reporting as the test suite stabilises.

### 7. Co-located Frontend Tests

Frontend test files live next to their source files (`page.test.tsx` alongside `page.tsx`). This makes it easy to find tests for a given component and encourages developers to write tests as part of feature work.

### 8. Accessibility Testing as Standard Practice

The frontend includes `*.a11y.test.tsx` files that run automated accessibility audits via jest-axe. These tests are part of the standard `npm test` run, not a separate step, ensuring a11y regressions are caught early.
