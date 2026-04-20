"""Phase 0a — tests for new response-shape models + transform helpers.

Covers:
- RawExtraction + CanonicalExtraction shapes
- to_raw_extraction / to_canonical_extraction helpers (field renames, extras)
- InvoiceExtraction's new classifier + raw_labels + extra_fields fields
- PerInvoiceResult carries both new + legacy shapes
- ExtractionResponse top-level back-compat aliases
"""

from __future__ import annotations

from src.extraction.models import (
    CanonicalExtractionDetails,
    ExtractionResponse,
    InvoiceExtraction,
    LineItem,
    LineItemCanonical,
    LineItemResult,
    PageRange,
    PerInvoiceResult,
    QualityScore,
    RawExtraction,
    to_canonical_extraction,
    to_line_item_results,
    to_raw_extraction,
)


class TestInvoiceExtractionNewFields:
    def test_default_classifier_values(self):
        inv = InvoiceExtraction()
        assert inv.document_type == "invoice"
        assert inv.is_invoice_confidence == 1.0

    def test_classifier_fields_serialise(self):
        inv = InvoiceExtraction(
            document_type="receipt",
            is_invoice_confidence=0.42,
        )
        assert inv.document_type == "receipt"
        assert inv.is_invoice_confidence == 0.42

    def test_raw_labels_and_extra_fields_default_empty(self):
        inv = InvoiceExtraction()
        assert inv.raw_labels == {}
        assert inv.extra_fields == {}

    def test_raw_labels_accepts_arbitrary_keys(self):
        inv = InvoiceExtraction(raw_labels={"Invoice No.": "INV-1", "Bill To": "Acme"})
        assert inv.raw_labels["Invoice No."] == "INV-1"

    def test_line_item_has_raw_labels_and_extras(self):
        li = LineItem(
            description="Widget",
            raw_labels={"Product Name": "Widget"},
            extra_fields={"Route": "42"},
        )
        assert li.raw_labels == {"Product Name": "Widget"}
        assert li.extra_fields == {"Route": "42"}


class TestToRawExtraction:
    def test_empty_invoice_produces_empty_raw(self):
        raw = to_raw_extraction(InvoiceExtraction())
        assert raw == RawExtraction(details={})

    def test_details_contains_header_and_summary_raw_labels(self):
        inv = InvoiceExtraction(
            raw_labels={"Invoice No.": "INV-1", "Total": "$100"},
        )
        raw = to_raw_extraction(inv)
        assert raw.details == {"Invoice No.": "INV-1", "Total": "$100"}

    def test_raw_extraction_does_not_carry_line_items(self):
        """Per-line raw labels are now on each LineItemResult, not on RawExtraction."""
        inv = InvoiceExtraction(
            line_items=[LineItem(raw_labels={"Product": "A"})]
        )
        raw = to_raw_extraction(inv)
        # RawExtraction no longer has a line_items field.
        assert not hasattr(raw, "line_items")


class TestToLineItemResults:
    def test_empty_line_items_produces_empty_list(self):
        assert to_line_item_results(InvoiceExtraction()) == []

    def test_each_line_item_has_raw_and_canonical(self):
        inv = InvoiceExtraction(
            line_items=[
                LineItem(
                    description="Widget",
                    quantity=2,
                    unit_price=5.0,
                    total=10.0,
                    raw_labels={"Product": "Widget", "Qty": "2", "Price": "$5.00"},
                ),
            ]
        )
        results = to_line_item_results(inv)
        assert len(results) == 1
        item = results[0]
        # Raw side: literal PDF labels for THIS line.
        assert item.raw_extraction == {"Product": "Widget", "Qty": "2", "Price": "$5.00"}
        # Canonical side: DB-column-keyed values.
        assert item.canonical_extraction.description == "Widget"
        assert item.canonical_extraction.quantity == 2.0
        assert item.canonical_extraction.unit_price == 5.0
        assert item.canonical_extraction.extended_price == 10.0

    def test_renames_apply_in_canonical_per_line(self):
        inv = InvoiceExtraction(
            line_items=[
                LineItem(description="X", total=7.5, unit_of_measure="CS"),
            ]
        )
        [item] = to_line_item_results(inv)
        assert item.canonical_extraction.extended_price == 7.5  # total → extended_price
        assert item.canonical_extraction.unit == "CS"  # unit_of_measure → unit

    def test_per_line_extras_preserved(self):
        inv = InvoiceExtraction(
            line_items=[LineItem(description="X", extra_fields={"Route": "42"})]
        )
        [item] = to_line_item_results(inv)
        assert item.canonical_extraction.extra_fields == {"Route": "42"}

    def test_multiple_lines_keep_independent_raw_and_canonical(self):
        inv = InvoiceExtraction(
            line_items=[
                LineItem(description="A", total=10.0, raw_labels={"Product": "A"}),
                LineItem(description="B", total=20.0, raw_labels={"Product": "B"}),
            ]
        )
        results = to_line_item_results(inv)
        assert len(results) == 2
        assert results[0].raw_extraction == {"Product": "A"}
        assert results[1].raw_extraction == {"Product": "B"}
        assert results[0].canonical_extraction.description == "A"
        assert results[1].canonical_extraction.description == "B"


class TestToCanonicalExtraction:
    def test_header_fields_passthrough(self):
        inv = InvoiceExtraction(
            invoice_number="INV-1",
            invoice_date="2026-06-15",
            vendor_name="Acme",
            currency="USD",
        )
        canon = to_canonical_extraction(inv)
        assert canon.details.invoice_number == "INV-1"
        assert canon.details.invoice_date == "2026-06-15"
        assert canon.details.vendor_name == "Acme"
        assert canon.details.currency == "USD"

    def test_subtotal_renamed_to_subtotal_amount(self):
        inv = InvoiceExtraction(subtotal=100.00, tax_amount=10.00, total_amount=110.00)
        canon = to_canonical_extraction(inv)
        assert canon.details.subtotal_amount == 100.00
        assert canon.details.tax_amount == 10.00
        assert canon.details.total_amount == 110.00

    def test_header_extras_preserved(self):
        inv = InvoiceExtraction(extra_fields={"Driver Name": "John D."})
        canon = to_canonical_extraction(inv)
        assert canon.details.extra_fields == {"Driver Name": "John D."}

    def test_document_type_and_confidence_propagate(self):
        inv = InvoiceExtraction(document_type="purchase_order", is_invoice_confidence=0.1)
        canon = to_canonical_extraction(inv)
        assert canon.document_type == "purchase_order"
        assert canon.is_invoice_confidence == 0.1

    def test_canonical_extraction_does_not_carry_line_items(self):
        """Line items are surfaced via LineItemResult (see TestToLineItemResults),
        not nested under CanonicalExtraction."""
        inv = InvoiceExtraction(
            line_items=[LineItem(description="X", total=5.0)]
        )
        canon = to_canonical_extraction(inv)
        assert not hasattr(canon, "line_items")

    def test_none_fields_omitted_from_details(self):
        """Fields with None in InvoiceExtraction shouldn't clobber defaults in details."""
        inv = InvoiceExtraction(invoice_number="INV-1")  # all others None
        canon = to_canonical_extraction(inv)
        assert canon.details.invoice_number == "INV-1"
        # Untouched fields remain None (pydantic default).
        assert canon.details.vendor_name is None
        assert canon.details.total_amount is None


class TestPerInvoiceResultShape:
    def test_carries_header_summary_and_line_items_with_raw_canonical_split(self):
        inv = InvoiceExtraction(
            invoice_number="INV-1",
            vendor_name="Acme",
            line_items=[LineItem(description="W", total=10.0, raw_labels={"P": "W"})],
        )
        result = PerInvoiceResult(
            raw_extraction=to_raw_extraction(inv),
            canonical_extraction=to_canonical_extraction(inv),
            line_items=to_line_item_results(inv),
            quality=QualityScore(),
            pages=PageRange(start=1, end=1),
            extraction=inv,  # legacy alias
        )
        # Top-level header + summary: raw/canonical split.
        assert result.canonical_extraction.details.invoice_number == "INV-1"
        # Per-line: raw/canonical split.
        assert len(result.line_items) == 1
        assert isinstance(result.line_items[0], LineItemResult)
        assert result.line_items[0].raw_extraction == {"P": "W"}
        assert result.line_items[0].canonical_extraction.extended_price == 10.0
        # Legacy alias still works
        assert result.extraction.invoice_number == "INV-1"
        assert result.extraction.vendor_name == "Acme"


class TestExtractionResponseTopLevelAliases:
    def test_response_keeps_flat_top_level_extraction(self):
        inv = InvoiceExtraction(invoice_number="INV-1", total_amount=100.0)
        result = PerInvoiceResult(
            raw_extraction=to_raw_extraction(inv),
            canonical_extraction=to_canonical_extraction(inv),
            line_items=to_line_item_results(inv),
            quality=QualityScore(score=95),
            pages=PageRange(start=1, end=1),
            extraction=inv,
        )
        response = ExtractionResponse(
            invoices=[result],
            extraction=inv,
            quality=result.quality,
        )
        # Old callers reading response.extraction.invoice_number still work.
        assert response.extraction.invoice_number == "INV-1"
        assert response.extraction.total_amount == 100.0
        assert response.quality.score == 95
        # New callers reading response.invoices[0].canonical_extraction still work.
        assert response.invoices[0].canonical_extraction.details.invoice_number == "INV-1"


class TestCanonicalExtractionAllowsExtraKeys:
    """`extra='allow'` on CanonicalExtractionDetails + LineItemCanonical lets
    org-custom canonical fields land alongside the known ones (Phase 5a
    dynamic-schema prep)."""

    def test_details_accepts_extra_canonical_keys(self):
        details = CanonicalExtractionDetails(invoice_number="INV-1")
        # Simulate org-added canonical field like `driver_name` being set.
        details_dict = details.model_dump()
        details_dict["driver_name"] = "John D."
        rebuilt = CanonicalExtractionDetails(**details_dict)
        assert rebuilt.model_dump()["driver_name"] == "John D."

    def test_line_item_accepts_extra_canonical_keys(self):
        item = LineItemCanonical(description="W")
        d = item.model_dump()
        d["sku"] = "ABC-123"
        rebuilt = LineItemCanonical(**d)
        assert rebuilt.model_dump()["sku"] == "ABC-123"


class TestBackwardCompatExtractionParses:
    """A mocked Gemini response with NO new fields should still parse — the
    old path keeps working until Phase 5b removes legacy code."""

    def test_old_response_parses_with_defaults(self):
        # Only the original 17 fields present.
        inv = InvoiceExtraction(
            invoice_number="INV-1",
            invoice_date="2026-01-01",
            vendor_name="Old Vendor",
            total_amount=50.00,
            currency="USD",
        )
        # New fields take defaults.
        assert inv.document_type == "invoice"
        assert inv.is_invoice_confidence == 1.0
        assert inv.raw_labels == {}
        assert inv.extra_fields == {}

    def test_transform_on_old_inv_yields_empty_raw_details(self):
        inv = InvoiceExtraction(invoice_number="INV-1", vendor_name="V")
        raw = to_raw_extraction(inv)
        # raw_labels was never populated → details empty (audit just shows empty).
        assert raw.details == {}
        # But canonical still works.
        canon = to_canonical_extraction(inv)
        assert canon.details.invoice_number == "INV-1"
        # And line_items helper returns an empty list for empty input.
        assert to_line_item_results(inv) == []
