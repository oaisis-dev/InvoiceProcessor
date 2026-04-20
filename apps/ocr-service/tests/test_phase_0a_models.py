"""Phase 0a + 5b — canonical storage-shape model tests.

Covers the worker-facing shapes (RawExtraction / CanonicalExtraction /
LineItemResult / PerInvoiceResult / ExtractionResponse) after Phase 5b removed
the hardcoded `InvoiceExtraction` / `LineItem` LLM-output models and the
transform helpers. Those shapes are now populated directly by the dynamic
Pydantic model the engine builds per request.
"""

from __future__ import annotations

from src.extraction.models import (
    CanonicalExtraction,
    CanonicalExtractionDetails,
    ExtractionResponse,
    LineItemCanonical,
    LineItemResult,
    PageRange,
    PerInvoiceResult,
    QualityScore,
    RawExtraction,
)


class TestRawExtractionShape:
    def test_empty_default(self):
        raw = RawExtraction()
        assert raw.details == {}

    def test_accepts_arbitrary_literal_labels(self):
        raw = RawExtraction(details={"Invoice No.": "INV-1", "Total": "$100"})
        assert raw.details == {"Invoice No.": "INV-1", "Total": "$100"}

    def test_does_not_carry_line_items(self):
        """Per-line raw labels live on each LineItemResult, not on
        invoice-level RawExtraction."""
        raw = RawExtraction(details={"Invoice No.": "INV-1"})
        assert not hasattr(raw, "line_items")


class TestCanonicalExtractionShape:
    def test_classifier_defaults(self):
        canonical = CanonicalExtraction()
        assert canonical.document_type == "invoice"
        assert canonical.is_invoice_confidence == 1.0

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

    def test_details_does_not_carry_line_items(self):
        canonical = CanonicalExtraction()
        assert not hasattr(canonical, "line_items")


class TestLineItemResultShape:
    def test_each_line_has_its_own_raw_and_canonical_split(self):
        item = LineItemResult(
            raw_extraction={"Product": "Widget", "Qty": "2"},
            canonical_extraction=LineItemCanonical(
                description="Widget",
                quantity=2.0,
                unit_price=5.0,
                extended_price=10.0,
            ),
        )
        assert item.raw_extraction == {"Product": "Widget", "Qty": "2"}
        assert item.canonical_extraction.description == "Widget"
        assert item.canonical_extraction.extended_price == 10.0

    def test_line_item_canonical_accepts_extra_keys(self):
        item = LineItemCanonical(description="W")
        d = item.model_dump()
        d["sku"] = "ABC-123"
        rebuilt = LineItemCanonical(**d)
        assert rebuilt.model_dump()["sku"] == "ABC-123"


class TestPerInvoiceResultShape:
    def test_carries_header_summary_and_line_items_with_raw_canonical_split(self):
        result = PerInvoiceResult(
            raw_extraction=RawExtraction(details={"Invoice No.": "INV-1"}),
            canonical_extraction=CanonicalExtraction(
                details=CanonicalExtractionDetails(
                    invoice_number="INV-1",
                    vendor_name="Acme",
                ),
            ),
            line_items=[
                LineItemResult(
                    raw_extraction={"P": "W"},
                    canonical_extraction=LineItemCanonical(
                        description="W",
                        extended_price=10.0,
                    ),
                )
            ],
            quality=QualityScore(),
            pages=PageRange(start=1, end=1),
        )
        assert result.canonical_extraction.details.invoice_number == "INV-1"
        assert len(result.line_items) == 1
        assert result.line_items[0].raw_extraction == {"P": "W"}
        assert result.line_items[0].canonical_extraction.extended_price == 10.0
        # Phase 5b removed the legacy `.extraction` alias.
        assert "extraction" not in PerInvoiceResult.model_fields


class TestExtractionResponseShape:
    """Phase 5b removed the top-level `response.extraction` / `response.quality`
    back-compat aliases. Callers read `response.invoices[i]` instead."""

    def test_response_exposes_invoices_only(self):
        result = PerInvoiceResult(
            raw_extraction=RawExtraction(),
            canonical_extraction=CanonicalExtraction(
                details=CanonicalExtractionDetails(
                    invoice_number="INV-1",
                    total_amount=100.0,
                ),
            ),
            line_items=[],
            quality=QualityScore(score=95),
            pages=PageRange(start=1, end=1),
        )
        response = ExtractionResponse(invoices=[result])
        assert len(response.invoices) == 1
        assert response.invoices[0].canonical_extraction.details.invoice_number == "INV-1"
        assert response.invoices[0].quality.score == 95
        # The removed aliases are gone from the schema.
        assert "extraction" not in ExtractionResponse.model_fields
        assert "quality" not in ExtractionResponse.model_fields
