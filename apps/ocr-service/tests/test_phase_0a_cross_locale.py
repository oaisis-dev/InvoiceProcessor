"""Phase 0a — cross-locale spot check.

Simulates the full flow for a UK-format invoice (DD/MM/YYYY dates, GBP):
- Gemini (mocked) emits InvoiceExtraction with ISO-canonicalised date.
- Transform helpers produce RawExtraction (literal labels) + CanonicalExtraction
  (canonical values).

Fixture PDF (`tests/fixtures/pdfs/phase-0a-uk-delivery-date.pdf`) is the committed
artifact; this test uses the fixture's KNOWN content to assert the contract.
Actual PDF → Gemini extraction is deferred to integration tests (Phase 5b uses
this same fixture to verify end-to-end OCR + worker).
"""

from __future__ import annotations

from pathlib import Path

from src.extraction.models import (
    InvoiceExtraction,
    LineItem,
    to_canonical_extraction,
    to_line_item_results,
    to_raw_extraction,
)

# Repo root → tests/fixtures/pdfs/
FIXTURE = (
    Path(__file__).resolve().parents[3]
    / "tests"
    / "fixtures"
    / "pdfs"
    / "phase-0a-uk-delivery-date.pdf"
)


class TestFixtureCommitted:
    def test_uk_fixture_exists(self):
        assert FIXTURE.exists(), (
            f"UK fixture missing at {FIXTURE}. "
            "Regenerate via: python tests/fixtures/pdfs/generators/uk_delivery_date.py"
        )

    def test_uk_fixture_nonempty(self):
        assert FIXTURE.stat().st_size > 500  # trivially non-empty PDF


class TestUKInvoiceTransform:
    """Mocks what Gemini would return for the UK fixture after applying the
    prompt's date/amount canonicalisation rules (Shift D)."""

    def _mocked_gemini_response(self) -> InvoiceExtraction:
        """Shape mimicking what a well-behaved Gemini would emit for the UK fixture.
        Dates → ISO, amounts → decimal floats, currency stripped, GBP code preserved.
        `Delivery Date` + `Driver Name` are not in the hardcoded schema → they
        land in extra_fields (until Phase 5b supplies them as canonical fields)."""
        return InvoiceExtraction(
            invoice_number="INV-2026-0042",
            invoice_date="2026-06-15",  # ← canonicalised from "15/06/2026"
            due_date="2026-07-15",  # ← from "15/07/2026"
            vendor_name="Metro Cash & Carry UK Ltd",
            vendor_address="Vicarage Lane, London E15 4HJ",
            customer_name="Cozzini Brothers Restaurant Ltd",
            customer_address="42 Old Street, London EC1V 9BD",
            subtotal=168.98,  # ← from "£168,98"
            tax_amount=33.80,
            tax_rate=20.0,
            total_amount=202.78,
            currency="GBP",
            purchase_order_number="PO-2026-892",
            line_items=[
                LineItem(
                    description="APRON BIB NO PKT SPUN",
                    quantity=12,
                    unit_price=3.34,
                    total=40.08,
                    raw_labels={
                        "Product Name": "APRON BIB NO PKT SPUN",
                        "Qty": "12",
                        "Unit Price": "£3,34",
                        "Amount": "£40,08",
                    },
                ),
            ],
            document_type="invoice",
            is_invoice_confidence=0.97,
            raw_labels={
                "Invoice No.": "INV-2026-0042",
                "Date": "15/06/2026",
                "Due": "15/07/2026",
                "Delivery Date": "15/06/2026",
                "Driver Name": "John D.",
                "P.O. #": "PO-2026-892",
                "Total": "£202,78",
                "Subtotal": "£168,98",
                "VAT 20%": "£33,80",
            },
            extra_fields={
                # Labels without a matching canonical field → extras.
                "Delivery Date": "2026-06-15",
                "Driver Name": "John D.",
            },
        )

    def test_dates_are_iso_in_canonical(self):
        inv = self._mocked_gemini_response()
        canon = to_canonical_extraction(inv)
        assert canon.details.invoice_date == "2026-06-15"
        assert canon.details.due_date == "2026-07-15"

    def test_currency_preserved(self):
        inv = self._mocked_gemini_response()
        canon = to_canonical_extraction(inv)
        assert canon.details.currency == "GBP"

    def test_amounts_are_numeric_not_strings(self):
        inv = self._mocked_gemini_response()
        canon = to_canonical_extraction(inv)
        assert canon.details.total_amount == 202.78
        assert isinstance(canon.details.total_amount, float)
        assert canon.details.subtotal_amount == 168.98
        assert canon.details.tax_amount == 33.80

    def test_raw_extraction_keeps_literal_uk_labels(self):
        inv = self._mocked_gemini_response()
        raw = to_raw_extraction(inv)
        # Literal DD/MM date + £-prefixed amounts preserved in audit trail.
        assert raw.details["Date"] == "15/06/2026"
        assert raw.details["Total"] == "£202,78"
        assert raw.details["Delivery Date"] == "15/06/2026"

    def test_unknown_labels_land_in_extras_header(self):
        inv = self._mocked_gemini_response()
        canon = to_canonical_extraction(inv)
        # Phase 0a: Delivery Date + Driver Name aren't in the hardcoded schema.
        # Phase 5b will make `delivery_date` a real canonical field and bind it.
        assert canon.details.extra_fields["Delivery Date"] == "2026-06-15"
        assert canon.details.extra_fields["Driver Name"] == "John D."

    def test_classifier_populated(self):
        inv = self._mocked_gemini_response()
        canon = to_canonical_extraction(inv)
        assert canon.document_type == "invoice"
        assert canon.is_invoice_confidence >= 0.9

    def test_line_item_carries_its_own_raw_canonical_split(self):
        inv = self._mocked_gemini_response()
        items = to_line_item_results(inv)
        assert len(items) == 1
        line = items[0]
        # Raw side: literal PDF labels for this line.
        assert line.raw_extraction["Product Name"] == "APRON BIB NO PKT SPUN"
        assert line.raw_extraction["Unit Price"] == "£3,34"
        # Canonical side: DB-column-keyed values with rename applied.
        assert line.canonical_extraction.description == "APRON BIB NO PKT SPUN"
        assert line.canonical_extraction.extended_price == 40.08  # total → extended_price
