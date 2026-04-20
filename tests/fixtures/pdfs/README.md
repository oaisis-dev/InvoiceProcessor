# PDF Fixtures

Central directory for PDF test fixtures shared across multiple packages (OCR service, worker pipeline, dashboard E2E).

## Why centralised here

The same fixture is often exercised by multiple layers:
- OCR service's extraction tests
- Worker pipeline integration tests
- Dashboard end-to-end tests

Keeping one canonical copy at the repo root avoids drift between duplicated fixtures.

## Naming convention

```
phase-<PHASE_ID>-<short-description>.pdf
```

Examples:
- `phase-0a-uk-delivery-date.pdf` — UK-format invoice with a `Delivery Date` field, used in Phase 0a cross-locale canonicalisation test.
- `phase-0a-driver-name.pdf` — US-format invoice with a `Driver Name` label outside the hardcoded schema.
- `phase-0b-multi-invoice.pdf` — single PDF containing multiple invoices, for sibling-inline-normalize testing.

Keep filenames descriptive. Filename alone should hint at what the fixture verifies.

## Referencing fixtures from tests

Relative path from the test file up to the repo root, then down:

- Python (pytest): `Path(__file__).parents[3] / "tests" / "fixtures" / "pdfs" / "phase-0a-uk-delivery-date.pdf"`
- TypeScript (bun:test / vitest): `path.resolve(__dirname, "../../../../tests/fixtures/pdfs/phase-0a-uk-delivery-date.pdf")`
- Playwright: `tests/fixtures/pdfs/phase-X-....pdf` (from repo root)

Prefer a small helper in each package that resolves the path, so tests don't duplicate traversal logic.

## Generators

Fixtures that can be generated programmatically live in `generators/` as Python scripts using `reportlab`. Check in both the generator **and** the generated PDF — the generator documents intent; the PDF is the committed artifact (deterministic, reviewable, doesn't need regeneration in CI).

Regenerate by running the generator directly:

```
python tests/fixtures/pdfs/generators/uk_delivery_date.py
```

Output lands in `tests/fixtures/pdfs/phase-<ID>-<name>.pdf`.

## Fixture index

| File | Created for | Key labels the fixture exercises |
|---|---|---|
| `phase-0a-uk-delivery-date.pdf` | Phase 0a cross-locale canonicalisation test | `Invoice No.`, `Date: 15/06/2026` (DD/MM), `Delivery Date`, `Driver Name`, `P.O. #`, UK £ amounts with European digit grouping (`£3,34`) |

Add a row here whenever you commit a new fixture.
