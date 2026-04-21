"""Phase 0a + 5b — cross-locale spot check on the canonical storage shapes.

Simulates what the dynamic Pydantic model (build_canonical_extraction_model)
produces for a UK-format invoice (DD/MM/YYYY dates, GBP) AFTER the LLM has
applied the prompt's date/amount canonicalisation rules (Shift D). The fixture
PDF stays committed for the end-to-end Phase 5b integration run; this test
verifies the contract without hitting Gemini.
"""

from __future__ import annotations

from pathlib import Path

from src.extraction.models import (
    CanonicalExtraction,
    RawExtraction,
    build_canonical_extraction_model,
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


class TestUKInvoiceDynamicShape:
    """What Gemini emits for the UK fixture under a dynamic canonical-fields
    schema, after the prompt's date/amount canonicalisation rules. The shape
    is then validated straight into RawExtraction / CanonicalExtraction
    (the same path main.py takes on the happy branch)."""

    def _specs(self):
        from src.extraction.models import CanonicalFieldSpec

        def _spec(key, section, dtype, aliases=None):
            return CanonicalFieldSpec(
                field_key=key,
                display_name=key.replace("_", " ").title(),
                section_type=section,
                data_type=dtype,
                aliases=aliases or [],
            )

        return [
            _spec("invoice_number", "header", "text", ["Invoice #", "Invoice No."]),
            _spec("invoice_date", "header", "date", ["Date"]),
            _spec("due_date", "header", "date", ["Due"]),
            _spec("vendor_name", "header", "text", ["Vendor"]),
            _spec("customer_name", "header", "text", ["Customer", "Bill To"]),
            _spec("currency", "header", "text"),
            _spec("purchase_order_number", "header", "text", ["P.O. #"]),
            _spec("subtotal_amount", "summary", "currency_amount", ["Subtotal"]),
            _spec("tax_amount", "summary", "currency_amount", ["VAT", "Tax"]),
            _spec("tax_rate", "summary", "number"),
            _spec("total_amount", "summary", "currency_amount", ["Total"]),
            _spec("delivery_date", "header", "date", ["Delivery Date"]),
            _spec("driver_name", "header", "text", ["Driver Name"]),
            _spec("description", "line_item", "text", ["Product Name"]),
            _spec("quantity", "line_item", "number", ["Qty"]),
            _spec("unit_price", "line_item", "currency_amount", ["Unit Price"]),
            _spec("extended_price", "line_item", "currency_amount", ["Amount"]),
        ]

    def _mocked_gemini_dict(self) -> dict:
        """Shape the dynamic model would accept for the UK fixture — dates in
        ISO, amounts as floats, currency code preserved, literal PDF labels
        retained under raw for audit. Two top-level blocks (raw, canonical);
        line items live inside each block at raw.line_items / canonical.line_items."""
        return {
            "raw": {
                "details": [
                    {"label": "Invoice No.", "value": "INV-2026-0042"},
                    {"label": "Date", "value": "15/06/2026"},
                    {"label": "Due", "value": "15/07/2026"},
                    {"label": "Delivery Date", "value": "15/06/2026"},
                    {"label": "Driver Name", "value": "John D."},
                    {"label": "P.O. #", "value": "PO-2026-892"},
                    {"label": "Total", "value": "£202,78"},
                    {"label": "Subtotal", "value": "£168,98"},
                    {"label": "VAT 20%", "value": "£33,80"},
                ],
                "line_items": [
                    [
                        {"label": "Product Name", "value": "APRON BIB NO PKT SPUN"},
                        {"label": "Qty", "value": "12"},
                        {"label": "Unit Price", "value": "£3,34"},
                        {"label": "Amount", "value": "£40,08"},
                    ],
                ],
            },
            "canonical": {
                "details": {
                    "invoice_number": "INV-2026-0042",
                    "invoice_date": "2026-06-15",
                    "due_date": "2026-07-15",
                    "vendor_name": "Metro Cash & Carry UK Ltd",
                    "customer_name": "Cozzini Brothers Restaurant Ltd",
                    "currency": "GBP",
                    "purchase_order_number": "PO-2026-892",
                    "subtotal_amount": 168.98,
                    "tax_amount": 33.80,
                    "tax_rate": 20.0,
                    "total_amount": 202.78,
                    "delivery_date": "2026-06-15",
                    "driver_name": "John D.",
                    "extra_fields": [],
                },
                "line_items": [
                    {
                        "description": "APRON BIB NO PKT SPUN",
                        "quantity": 12.0,
                        "unit_price": 3.34,
                        "extended_price": 40.08,
                        "extra_fields": [],
                    },
                ],
                "document_type": "invoice",
                "is_invoice_confidence": 0.97,
            },
        }

    def test_dynamic_model_accepts_uk_shape(self):
        from src.main import _fold_extra_fields_in_canonical, _fold_label_pairs

        Model = build_canonical_extraction_model(self._specs())
        instance = Model(**self._mocked_gemini_dict())
        dyn = instance.model_dump()

        # What main.py does after Gemini returns: fold each list-of-pairs
        # block (raw labels + canonical extra_fields) to a dict, then
        # validate into the static RawExtraction/CanonicalExtraction shapes
        # the worker consumes.
        raw = RawExtraction.model_validate({
            "details": _fold_label_pairs(dyn["raw"].get("details")),
            "line_items": [
                _fold_label_pairs(li) for li in (dyn["raw"].get("line_items") or [])
            ],
        })
        _fold_extra_fields_in_canonical(dyn["canonical"])
        canonical = CanonicalExtraction.model_validate(dyn["canonical"])

        # Dates canonicalised to ISO.
        assert canonical.details.model_dump()["invoice_date"] == "2026-06-15"
        assert canonical.details.model_dump()["due_date"] == "2026-07-15"

        # Delivery date bound as a real canonical field (Phase 5b).
        assert canonical.details.model_dump()["delivery_date"] == "2026-06-15"
        assert canonical.details.model_dump()["driver_name"] == "John D."

        # Currency code preserved.
        assert canonical.details.model_dump()["currency"] == "GBP"

        # Amounts are floats, not strings.
        assert isinstance(canonical.details.model_dump()["total_amount"], float)
        assert canonical.details.model_dump()["total_amount"] == 202.78
        assert canonical.details.model_dump()["subtotal_amount"] == 168.98
        assert canonical.details.model_dump()["tax_amount"] == 33.80

        # Raw labels retained verbatim for audit.
        assert raw.details["Date"] == "15/06/2026"
        assert raw.details["Total"] == "£202,78"

        # Line items: raw block has per-line literal labels, canonical block
        # has per-line canonical values.
        assert len(raw.line_items) == 1
        assert raw.line_items[0]["Product Name"] == "APRON BIB NO PKT SPUN"
        assert raw.line_items[0]["Unit Price"] == "£3,34"

        assert len(canonical.line_items) == 1
        line = canonical.line_items[0]
        assert line.description == "APRON BIB NO PKT SPUN"
        assert line.extended_price == 40.08
        assert line.quantity == 12.0

        # Classifier populated.
        assert canonical.document_type == "invoice"
        assert canonical.is_invoice_confidence >= 0.9
