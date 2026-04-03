"""Tests for cross-field math validation."""

from src.extraction.math_validation import fix_math_consistency
from src.extraction.models import InvoiceExtraction


class TestMathValidation:
    def test_calculates_missing_total(self):
        result = InvoiceExtraction(subtotal=100.00, tax_amount=8.25)
        fixed = fix_math_consistency(result)
        assert fixed.total_amount == 108.25

    def test_calculates_missing_subtotal(self):
        result = InvoiceExtraction(total_amount=108.25, tax_amount=8.25)
        fixed = fix_math_consistency(result)
        assert fixed.subtotal == 100.00

    def test_calculates_missing_tax(self):
        result = InvoiceExtraction(total_amount=108.25, subtotal=100.00)
        fixed = fix_math_consistency(result)
        assert fixed.tax_amount == 8.25

    def test_calculates_tax_from_rate(self):
        result = InvoiceExtraction(subtotal=100.00, tax_rate=8.25)
        fixed = fix_math_consistency(result)
        assert fixed.tax_amount == 8.25
        assert fixed.total_amount == 108.25

    def test_calculates_tax_rate(self):
        result = InvoiceExtraction(subtotal=100.00, tax_amount=8.25, total_amount=108.25)
        fixed = fix_math_consistency(result)
        assert fixed.tax_rate == 8.25

    def test_does_not_overwrite_existing(self):
        result = InvoiceExtraction(
            total_amount=108.25, subtotal=100.00, tax_amount=8.25
        )
        fixed = fix_math_consistency(result)
        assert fixed.total_amount == 108.25
        assert fixed.subtotal == 100.00
        assert fixed.tax_amount == 8.25

    def test_handles_all_none(self):
        result = InvoiceExtraction()
        fixed = fix_math_consistency(result)
        assert fixed.total_amount is None
        assert fixed.subtotal is None
        assert fixed.tax_amount is None
