"""Tests for quality scoring and confidence-weighted merging."""

from src.extraction.models import InvoiceExtraction, LineItem
from src.extraction.quality import confidence_weighted_merge, score_quality


class TestScoreQuality:
    def test_perfect_score(self):
        result = InvoiceExtraction(
            invoice_number="INV-001",
            invoice_date="2024-03-15",
            vendor_name="Sysco",
            total_amount=100.00,
            currency="USD",
            subtotal=90.00,
            tax_amount=10.00,
        )
        quality = score_quality(result)
        assert quality.score == 100
        assert quality.issues == []
        assert quality.missing_critical == []

    def test_missing_total_amount(self):
        result = InvoiceExtraction(
            vendor_name="Sysco",
            currency="USD",
            invoice_date="2024-03-15",
        )
        quality = score_quality(result)
        assert quality.score <= 70
        assert "total_amount" in quality.missing_critical

    def test_missing_all_critical(self):
        result = InvoiceExtraction()
        quality = score_quality(result)
        assert quality.score <= 10
        assert len(quality.missing_critical) == 3

    def test_amount_inconsistency(self):
        result = InvoiceExtraction(
            vendor_name="Sysco",
            total_amount=200.00,
            currency="USD",
            subtotal=100.00,
            tax_amount=10.00,  # 100 + 10 != 200
            invoice_date="2024-03-15",
        )
        quality = score_quality(result)
        assert "amount inconsistency" in " ".join(quality.issues)

    def test_missing_dates_penalty(self):
        result = InvoiceExtraction(
            vendor_name="Sysco",
            total_amount=100.00,
            currency="USD",
        )
        quality = score_quality(result)
        assert "missing all dates" in quality.issues


class TestConfidenceWeightedMerge:
    def test_fills_gaps(self):
        r1 = InvoiceExtraction(vendor_name="Sysco", total_amount=100.00)
        r2 = InvoiceExtraction(currency="USD", invoice_date="2024-03-15")
        q1 = score_quality(r1)
        q2 = score_quality(r2)

        merged = confidence_weighted_merge(r1, q1, r2, q2)
        assert merged.vendor_name == "Sysco"
        assert merged.total_amount == 100.00
        assert merged.currency == "USD"
        assert merged.invoice_date == "2024-03-15"

    def test_prefers_higher_confidence(self):
        r1 = InvoiceExtraction(
            vendor_name="Sys", total_amount=100.00, currency="USD",
            invoice_date="2024-03-15",
        )
        r2 = InvoiceExtraction(
            vendor_name="Sysco Corporation", total_amount=100.00, currency="USD",
            invoice_date="2024-03-15", subtotal=90.00, tax_amount=10.00,
        )
        q1 = score_quality(r1)
        q2 = score_quality(r2)

        merged = confidence_weighted_merge(r1, q1, r2, q2)
        # r2 has higher quality, but close — should use field heuristics
        # For vendor_name, prefers longer string
        assert merged.vendor_name == "Sysco Corporation"
