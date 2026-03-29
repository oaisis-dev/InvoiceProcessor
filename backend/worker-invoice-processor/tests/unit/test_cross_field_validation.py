"""Tests for src/utils/cross_field_validation.py."""

from __future__ import annotations

from src.domain.quality import FieldFix
from src.utils.cross_field_validation import (
    apply_consistency_fixes,
    validate_invoice_consistency,
)


class TestValidateInvoiceConsistency:
    """Test cross-field validation logic."""

    def test_consistent_data_is_valid(self) -> None:
        result = validate_invoice_consistency(
            invoice_info={"tax": "5.00"},
            line_items=[
                {"description": "A", "extended_price": 95.0},
            ],
            total_amount=100.0,
        )
        assert result.is_valid

    def test_total_mismatch_detected(self) -> None:
        result = validate_invoice_consistency(
            invoice_info={},
            line_items=[
                {"description": "A", "extended_price": 50.0},
                {"description": "B", "extended_price": 30.0},
            ],
            total_amount=100.0,
        )
        assert any(i.field == "total_amount" for i in result.issues)

    def test_tax_inferred_when_missing(self) -> None:
        result = validate_invoice_consistency(
            invoice_info={},
            line_items=[
                {"description": "A", "extended_price": 90.0},
            ],
            total_amount=100.0,
        )
        tax_fixes = [f for f in result.suggested_fixes if f.field == "tax"]
        assert len(tax_fixes) == 1
        assert abs(tax_fixes[0].value - 10.0) < 0.01

    def test_due_date_before_invoice_date_flagged(self) -> None:
        result = validate_invoice_consistency(
            invoice_info={},
            line_items=[],
            invoice_date="2025-03-15",
            due_date="2025-03-01",
        )
        assert any(i.field == "due_date" for i in result.issues)

    def test_valid_date_ordering_passes(self) -> None:
        result = validate_invoice_consistency(
            invoice_info={},
            line_items=[],
            invoice_date="2025-03-01",
            due_date="2025-03-15",
        )
        date_issues = [i for i in result.issues if i.field == "due_date"]
        assert date_issues == []

    def test_line_item_pricing_inconsistency_detected(self) -> None:
        result = validate_invoice_consistency(
            invoice_info={},
            line_items=[
                {
                    "description": "Widget",
                    "quantity": 10.0,
                    "unit_price": 5.0,
                    "extended_price": 100.0,  # Should be 50.0
                },
            ],
        )
        assert any("extended_price" in i.field for i in result.issues)

    def test_consistent_line_item_pricing_passes(self) -> None:
        result = validate_invoice_consistency(
            invoice_info={},
            line_items=[
                {
                    "description": "Widget",
                    "quantity": 10.0,
                    "unit_price": 5.0,
                    "extended_price": 50.0,
                },
            ],
        )
        pricing_issues = [i for i in result.issues if "extended_price" in i.field]
        assert pricing_issues == []

    def test_no_items_no_total_is_valid(self) -> None:
        result = validate_invoice_consistency(
            invoice_info={},
            line_items=[],
        )
        assert result.is_valid

    def test_small_total_mismatch_is_warning(self) -> None:
        result = validate_invoice_consistency(
            invoice_info={},
            line_items=[{"description": "A", "extended_price": 99.0}],
            total_amount=100.0,
        )
        mismatch_issues = [i for i in result.issues if i.field == "total_amount"]
        if mismatch_issues:
            assert mismatch_issues[0].severity == "warning"

    def test_tax_not_inferred_when_unreasonably_large(self) -> None:
        # total=100, items=20 → inferred tax=80 which is > 30% of total
        result = validate_invoice_consistency(
            invoice_info={},
            line_items=[{"description": "A", "extended_price": 20.0}],
            total_amount=100.0,
        )
        tax_fixes = [f for f in result.suggested_fixes if f.field == "tax"]
        assert tax_fixes == []


class TestApplyConsistencyFixes:
    def test_applies_fix_for_missing_field(self) -> None:
        info: dict[str, object] = {"number": "INV-001"}
        fixes = [FieldFix(field="tax", value=10.0, reason="computed")]
        result = apply_consistency_fixes(info, fixes)
        assert result["tax"] == 10.0
        assert result["number"] == "INV-001"

    def test_does_not_overwrite_existing_value(self) -> None:
        info: dict[str, object] = {"tax": 5.0}
        fixes = [FieldFix(field="tax", value=10.0, reason="computed")]
        result = apply_consistency_fixes(info, fixes)
        assert result["tax"] == 5.0  # Not overwritten

    def test_overwrites_zero_value(self) -> None:
        info: dict[str, object] = {"tax": 0}
        fixes = [FieldFix(field="tax", value=10.0, reason="computed")]
        result = apply_consistency_fixes(info, fixes)
        assert result["tax"] == 10.0

    def test_original_dict_unchanged(self) -> None:
        info: dict[str, object] = {"number": "INV-001"}
        fixes = [FieldFix(field="tax", value=10.0, reason="computed")]
        apply_consistency_fixes(info, fixes)
        assert "tax" not in info  # Original unmodified
