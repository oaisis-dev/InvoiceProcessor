"""Tests for quality scoring and confidence-weighted merging."""

from src.extraction.models import CanonicalFieldSpec
from src.extraction.quality import confidence_weighted_merge, score_quality


def _dyn(details: dict, line_items: list[dict] | None = None) -> dict:
    """Build the engine's two-block dynamic shape from a details dict."""
    return {
        "raw": {"details": {}, "line_items": []},
        "canonical": {
            "details": details,
            "line_items": line_items or [],
            "document_type": "invoice",
            "is_invoice_confidence": 1.0,
        },
    }


def _spec(field_key: str, *, section: str = "header", critical: bool = False) -> CanonicalFieldSpec:
    return CanonicalFieldSpec(
        field_key=field_key,
        display_name=field_key,
        section_type=section,  # type: ignore[arg-type]
        data_type="currency_amount" if "amount" in field_key else "text",
        is_critical=critical,
    )


class TestScoreQuality:
    def test_perfect_score_no_specs(self):
        dyn = _dyn({
            "invoice_number": "INV-001",
            "invoice_date": "2024-03-15",
            "vendor_name": "Sysco",
            "total_amount": 100.00,
            "subtotal_amount": 90.00,
            "tax_amount": 10.00,
        })
        quality = score_quality(dyn)
        assert quality.score == 100
        assert quality.issues == []
        assert quality.missing_critical == []

    def test_missing_critical_drops_below_threshold(self):
        dyn = _dyn({"vendor_name": "Sysco"})
        specs = [_spec("total_amount", critical=True)]
        quality = score_quality(dyn, field_specs=specs)
        assert quality.score < 70
        assert "total_amount" in quality.missing_critical

    def test_non_critical_field_not_penalised(self):
        dyn = _dyn({"vendor_name": "Sysco"})
        specs = [_spec("vendor_phone", critical=False)]
        quality = score_quality(dyn, field_specs=specs)
        assert quality.score == 100
        assert quality.missing_critical == []

    def test_amount_inconsistency_penalty(self):
        dyn = _dyn({
            "subtotal_amount": 100.00,
            "tax_amount": 10.00,
            "total_amount": 200.00,  # 100 + 10 != 200
        })
        quality = score_quality(dyn)
        assert "amount inconsistency" in " ".join(quality.issues)

    def test_negative_amount_invalid(self):
        dyn = _dyn({"total_amount": -50.00})
        quality = score_quality(dyn)
        assert "total_amount" in quality.invalid_fields

    def test_line_item_critical_satisfied_by_any_row(self):
        dyn = _dyn(
            details={"vendor_name": "Sysco"},
            line_items=[
                {"description": "Apron", "quantity": None},
                {"description": "Bib", "quantity": 6},
            ],
        )
        specs = [_spec("quantity", section="line_item", critical=True)]
        quality = score_quality(dyn, field_specs=specs)
        assert "quantity" not in quality.missing_critical


class TestConfidenceWeightedMerge:
    def test_fills_gaps(self):
        d1 = _dyn({"vendor_name": "Sysco", "total_amount": 100.00})
        d2 = _dyn({"currency": "USD", "invoice_date": "2024-03-15"})
        q1 = score_quality(d1)
        q2 = score_quality(d2)

        merged = confidence_weighted_merge(d1, q1, d2, q2)
        details = merged["canonical"]["details"]
        assert details["vendor_name"] == "Sysco"
        assert details["total_amount"] == 100.00
        assert details["currency"] == "USD"
        assert details["invoice_date"] == "2024-03-15"

    def test_prefers_longer_name_on_close_confidence(self):
        d1 = _dyn({"vendor_name": "Sys"})
        d2 = _dyn({"vendor_name": "Sysco Corporation"})
        q1 = score_quality(d1)
        q2 = score_quality(d2)
        merged = confidence_weighted_merge(d1, q1, d2, q2)
        assert merged["canonical"]["details"]["vendor_name"] == "Sysco Corporation"

    def test_line_items_prefers_more(self):
        d1 = _dyn({}, line_items=[{"description": "a"}])
        d2 = _dyn({}, line_items=[{"description": "a"}, {"description": "b"}])
        q1 = score_quality(d1)
        q2 = score_quality(d2)
        merged = confidence_weighted_merge(d1, q1, d2, q2)
        assert len(merged["canonical"]["line_items"]) == 2
