"""Tests for src/utils/result_merging.py — confidence-weighted merging."""

from __future__ import annotations

from src.ports.llm import ExtractionResult
from src.utils.result_merging import merge_extraction_results


def _make_result(
    vendor_name: str | None = None,
    invoice_number: str | None = None,
    total: str | None = None,
    line_items: list | None = None,
    doc_type: str = "invoice",
    confidence: float = 0.9,
) -> ExtractionResult:
    return ExtractionResult(
        invoice_info={"number": invoice_number, "total": total},
        vendor_info={"name": vendor_name},
        customer_info={},
        line_items=line_items or [],
        document_type=doc_type,
        is_invoice_confidence=confidence,
    )


class TestMergeExtractionResults:
    def test_prefers_non_null_from_secondary(self) -> None:
        primary = _make_result(vendor_name="Acme", invoice_number=None)
        secondary = _make_result(vendor_name=None, invoice_number="INV-100")
        merged = merge_extraction_results(primary, secondary)
        assert merged.vendor_info["name"] == "Acme"
        assert merged.invoice_info["number"] == "INV-100"

    def test_prefers_primary_when_both_present(self) -> None:
        primary = _make_result(vendor_name="Acme Corp")
        secondary = _make_result(vendor_name="Acme")
        merged = merge_extraction_results(primary, secondary, 0.8, 0.6)
        assert merged.vendor_info["name"] == "Acme Corp"

    def test_prefers_secondary_when_much_higher_confidence(self) -> None:
        primary = _make_result(vendor_name="Acme")
        secondary = _make_result(vendor_name="Acme Corporation Ltd")
        merged = merge_extraction_results(primary, secondary, 0.3, 0.9)
        assert merged.vendor_info["name"] == "Acme Corporation Ltd"

    def test_merges_line_items_prefers_primary(self) -> None:
        primary = _make_result(line_items=[{"description": "A"}, {"description": "B"}])
        secondary = _make_result(line_items=[{"description": "X"}])
        merged = merge_extraction_results(primary, secondary, 0.8, 0.6)
        assert len(merged.line_items) == 2

    def test_uses_secondary_items_when_primary_empty(self) -> None:
        primary = _make_result(line_items=[])
        secondary = _make_result(line_items=[{"description": "X"}])
        merged = merge_extraction_results(primary, secondary)
        assert len(merged.line_items) == 1

    def test_max_invoice_confidence(self) -> None:
        primary = _make_result(confidence=0.7)
        secondary = _make_result(confidence=0.95)
        merged = merge_extraction_results(primary, secondary)
        assert merged.is_invoice_confidence == 0.95

    def test_both_empty_returns_empty(self) -> None:
        primary = _make_result()
        secondary = _make_result()
        merged = merge_extraction_results(primary, secondary)
        assert merged.invoice_info is not None
        assert merged.vendor_info is not None

    def test_zero_numeric_treated_as_empty(self) -> None:
        """Numeric 0 in a merged dict field should yield to a non-zero secondary."""
        primary = ExtractionResult(
            invoice_info={"amount": 0}, vendor_info={}, customer_info={},
            line_items=[], raw_response="",
        )
        secondary = ExtractionResult(
            invoice_info={"amount": 500.0}, vendor_info={}, customer_info={},
            line_items=[], raw_response="",
        )
        merged = merge_extraction_results(primary, secondary)
        assert merged.invoice_info["amount"] == 500.0

    def test_preserves_raw_response(self) -> None:
        primary = ExtractionResult(
            invoice_info={}, vendor_info={}, customer_info={},
            line_items=[], raw_response="primary-raw",
        )
        secondary = ExtractionResult(
            invoice_info={}, vendor_info={}, customer_info={},
            line_items=[], raw_response="secondary-raw",
        )
        merged = merge_extraction_results(primary, secondary)
        assert merged.raw_response == "primary-raw"
