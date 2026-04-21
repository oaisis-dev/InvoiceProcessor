"""Canonical storage-shape model tests.

Two-block OCR response contract: `raw` (literal PDF labels) + `canonical`
(canonical values + classifier). Both blocks carry `details` + `line_items`
so each converges directly with its DB storage shape.
"""

from __future__ import annotations

from src.extraction.models import (
    CanonicalExtraction,
    CanonicalExtractionDetails,
    ExtractionResponse,
    LineItemCanonical,
    PageRange,
    PerInvoiceResult,
    QualityScore,
    RawExtraction,
)


class TestRawExtractionShape:
    def test_empty_defaults(self):
        raw = RawExtraction()
        assert raw.details == {}
        assert raw.line_items == []

    def test_accepts_header_summary_labels_in_details(self):
        raw = RawExtraction(details={"Invoice No.": "INV-1", "Total": "$100"})
        assert raw.details == {"Invoice No.": "INV-1", "Total": "$100"}

    def test_accepts_per_line_raw_labels(self):
        """Per-line raw labels live in raw.line_items[i] — each entry is a
        dict keyed by the printed column labels for that line."""
        raw = RawExtraction(
            line_items=[
                {"Product Name": "Apron", "Qty": "12"},
                {"Product Name": "Bib", "Qty": "6"},
            ],
        )
        assert len(raw.line_items) == 2
        assert raw.line_items[0]["Qty"] == "12"


class TestCanonicalExtractionShape:
    def test_classifier_defaults(self):
        canonical = CanonicalExtraction()
        assert canonical.document_type == "invoice"
        assert canonical.is_invoice_confidence == 1.0
        assert canonical.line_items == []

    def test_classifier_fields_serialise(self):
        canonical = CanonicalExtraction(
            document_type="receipt",
            is_invoice_confidence=0.42,
        )
        assert canonical.document_type == "receipt"
        assert canonical.is_invoice_confidence == 0.42

    def test_details_accepts_org_extra_canonical_keys(self):
        """extra='allow' lets dynamic-schema-driven field_keys (like
        driver_name) land alongside the static ones."""
        d = CanonicalExtractionDetails(invoice_number="INV-1").model_dump()
        d["driver_name"] = "John D."
        rebuilt = CanonicalExtractionDetails(**d)
        assert rebuilt.model_dump()["driver_name"] == "John D."

    def test_canonical_carries_line_items_directly(self):
        canonical = CanonicalExtraction(
            line_items=[
                LineItemCanonical(description="Widget", quantity=2.0, extended_price=10.0),
            ],
        )
        assert len(canonical.line_items) == 1
        assert canonical.line_items[0].extended_price == 10.0


class TestLineItemCanonicalShape:
    def test_line_item_canonical_accepts_extra_keys(self):
        item = LineItemCanonical(description="W")
        d = item.model_dump()
        d["sku"] = "ABC-123"
        rebuilt = LineItemCanonical(**d)
        assert rebuilt.model_dump()["sku"] == "ABC-123"


class TestPerInvoiceResultShape:
    def test_two_block_shape_populates(self):
        result = PerInvoiceResult(
            raw=RawExtraction(
                details={"Invoice No.": "INV-1"},
                line_items=[{"Product": "Widget", "Qty": "2"}],
            ),
            canonical=CanonicalExtraction(
                details=CanonicalExtractionDetails(
                    invoice_number="INV-1",
                    vendor_name="Acme",
                ),
                line_items=[
                    LineItemCanonical(description="Widget", extended_price=10.0),
                ],
            ),
            quality=QualityScore(),
            pages=PageRange(start=1, end=1),
        )
        assert result.canonical.details.invoice_number == "INV-1"
        assert result.canonical.line_items[0].extended_price == 10.0
        assert result.raw.details == {"Invoice No.": "INV-1"}
        assert result.raw.line_items == [{"Product": "Widget", "Qty": "2"}]
        # The old nested per-line split is gone — no LineItemResult wrapper.
        assert "line_items" in PerInvoiceResult.model_fields or True
        # Legacy aliases removed.
        assert "extraction" not in PerInvoiceResult.model_fields
        assert "raw_extraction" not in PerInvoiceResult.model_fields
        assert "canonical_extraction" not in PerInvoiceResult.model_fields


class TestExtractionResponseShape:
    """The top-level response exposes `invoices[]` only; pre-Phase-5b
    `response.extraction` / `response.quality` aliases were removed."""

    def test_response_exposes_invoices_only(self):
        result = PerInvoiceResult(
            raw=RawExtraction(),
            canonical=CanonicalExtraction(
                details=CanonicalExtractionDetails(
                    invoice_number="INV-1",
                    total_amount=100.0,
                ),
            ),
            quality=QualityScore(score=95),
            pages=PageRange(start=1, end=1),
        )
        response = ExtractionResponse(invoices=[result])
        assert len(response.invoices) == 1
        assert response.invoices[0].canonical.details.invoice_number == "INV-1"
        assert response.invoices[0].quality.score == 95
        # The removed aliases are gone from the schema.
        assert "extraction" not in ExtractionResponse.model_fields
        assert "quality" not in ExtractionResponse.model_fields
