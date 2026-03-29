"""Tests for src/utils/quality.py — extraction quality scoring."""

from __future__ import annotations

from src.domain.quality import QualityScore
from src.utils.quality import (
    calculate_quality_score,
    get_fields_needing_reextraction,
    is_quality_poor,
)


class TestCalculateQualityScore:
    """Test quality score computation for various extraction outcomes."""

    def test_perfect_extraction_scores_high(self) -> None:
        score = calculate_quality_score(
            invoice_info={"number": "INV-001", "date": "2025-01-15", "total": "100.00"},
            vendor_info={"name": "Acme Corp"},
            line_items=[{"description": "Widget", "extended_price": 100.0}],
            total_amount=100.0,
            vendor_name="Acme Corp",
            invoice_number="INV-001",
            invoice_date="2025-01-15",
        )
        assert score.score >= 80
        assert score.missing_critical_fields == []
        assert score.invalid_fields == []

    def test_missing_total_amount_penalised(self) -> None:
        score = calculate_quality_score(
            invoice_info={"number": "INV-001", "date": "2025-01-15"},
            vendor_info={"name": "Acme Corp"},
            line_items=[{"description": "Widget", "extended_price": 50.0}],
            total_amount=None,
            vendor_name="Acme Corp",
            invoice_number="INV-001",
            invoice_date="2025-01-15",
        )
        assert "total_amount" in score.missing_critical_fields
        assert score.score < 80

    def test_missing_vendor_name_penalised(self) -> None:
        score = calculate_quality_score(
            invoice_info={"number": "INV-001", "date": "2025-01-15", "total": "50.00"},
            vendor_info={},
            line_items=[{"description": "Widget", "extended_price": 50.0}],
            total_amount=50.0,
            vendor_name=None,
            invoice_number="INV-001",
            invoice_date="2025-01-15",
        )
        assert "vendor_name" in score.missing_critical_fields

    def test_missing_invoice_number_penalised(self) -> None:
        score = calculate_quality_score(
            invoice_info={"date": "2025-01-15", "total": "50.00"},
            vendor_info={"name": "Acme"},
            line_items=[{"description": "Widget", "extended_price": 50.0}],
            total_amount=50.0,
            vendor_name="Acme",
            invoice_number=None,
            invoice_date="2025-01-15",
        )
        assert "invoice_number" in score.missing_critical_fields

    def test_invalid_date_flagged(self) -> None:
        score = calculate_quality_score(
            invoice_info={},
            vendor_info={"name": "Acme"},
            line_items=[],
            total_amount=50.0,
            vendor_name="Acme",
            invoice_number="INV-001",
            invoice_date="not-a-date",
        )
        assert "invoice_date" in score.invalid_fields

    def test_empty_extraction_scores_very_low(self) -> None:
        score = calculate_quality_score(
            invoice_info={},
            vendor_info={},
            line_items=[],
        )
        assert score.score < 30
        assert len(score.missing_critical_fields) >= 3

    def test_no_line_items_penalised(self) -> None:
        score = calculate_quality_score(
            invoice_info={"number": "INV-001", "date": "2025-01-15", "total": "100.00"},
            vendor_info={"name": "Acme"},
            line_items=[],
            total_amount=100.0,
            vendor_name="Acme",
            invoice_number="INV-001",
            invoice_date="2025-01-15",
        )
        assert any("line items" in i.lower() for i in score.issues)

    def test_tax_bridges_gap_no_mismatch(self) -> None:
        """Tax in invoice_info should bridge the gap between items and total."""
        score = calculate_quality_score(
            invoice_info={"tax": "33.04"},
            vendor_info={"name": "Acme"},
            line_items=[
                {"description": "A", "extended_price": 233.17},
                {"description": "B", "extended_price": 200.00},
            ],
            total_amount=466.21,
            vendor_name="Acme",
            invoice_number="INV-001",
            invoice_date="2025-01-15",
        )
        # 233.17 + 200.00 + 33.04 = 466.21 → no mismatch
        assert not any("differs" in i.lower() for i in score.issues)

    def test_per_line_tax_bridges_gap(self) -> None:
        """Per-line tax_amount should bridge the gap between items and total."""
        score = calculate_quality_score(
            invoice_info={},
            vendor_info={"name": "Acme"},
            line_items=[
                {"description": "A", "extended_price": 100.0, "tax_amount": 8.25},
                {"description": "B", "extended_price": 50.0, "tax_amount": 4.13},
            ],
            total_amount=162.38,
            vendor_name="Acme",
            invoice_number="INV-001",
            invoice_date="2025-01-15",
        )
        # 100 + 50 + 8.25 + 4.13 = 162.38 → no mismatch
        assert not any("differs" in i.lower() for i in score.issues)

    def test_total_mismatch_penalised(self) -> None:
        score = calculate_quality_score(
            invoice_info={},
            vendor_info={"name": "Acme"},
            line_items=[
                {"description": "A", "extended_price": 50.0},
                {"description": "B", "extended_price": 30.0},
            ],
            total_amount=100.0,
            vendor_name="Acme",
            invoice_number="INV-001",
            invoice_date="2025-01-15",
        )
        # Items sum to 80, total is 100 → discrepancy of 20
        assert any("differs" in i.lower() or "discrepancy" in i.lower() for i in score.issues)

    def test_score_never_below_zero(self) -> None:
        score = calculate_quality_score(
            invoice_info={},
            vendor_info={},
            line_items=[],
        )
        assert score.score >= 0

    def test_invalid_currency_flagged(self) -> None:
        score = calculate_quality_score(
            invoice_info={"currency": "INVALID"},
            vendor_info={"name": "Acme"},
            line_items=[],
            total_amount=50.0,
            vendor_name="Acme",
            invoice_number="INV-001",
            invoice_date="2025-01-15",
            detected_currency="INVALID",
        )
        assert "currency" in score.invalid_fields


class TestIsQualityPoor:
    def test_high_score_not_poor(self) -> None:
        q = QualityScore(score=85)
        assert not is_quality_poor(q)

    def test_low_score_is_poor(self) -> None:
        q = QualityScore(score=50)
        assert is_quality_poor(q)

    def test_missing_critical_fields_is_poor_even_with_high_score(self) -> None:
        q = QualityScore(score=80, missing_critical_fields=["total_amount"])
        assert is_quality_poor(q)

    def test_custom_threshold(self) -> None:
        q = QualityScore(score=60)
        assert not is_quality_poor(q, threshold=50)
        assert is_quality_poor(q, threshold=70)


class TestGetFieldsNeedingReextraction:
    def test_combines_missing_and_invalid(self) -> None:
        q = QualityScore(
            score=40,
            missing_critical_fields=["total_amount", "vendor_name"],
            invalid_fields=["invoice_date"],
        )
        fields = get_fields_needing_reextraction(q)
        assert "total_amount" in fields
        assert "vendor_name" in fields
        assert "invoice_date" in fields

    def test_deduplicates(self) -> None:
        q = QualityScore(
            score=40,
            missing_critical_fields=["total_amount"],
            invalid_fields=["total_amount"],
        )
        fields = get_fields_needing_reextraction(q)
        assert fields.count("total_amount") == 1

    def test_empty_when_no_issues(self) -> None:
        q = QualityScore(score=90)
        assert get_fields_needing_reextraction(q) == []
