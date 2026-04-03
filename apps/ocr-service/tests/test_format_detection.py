"""Tests for document format detection."""

from src.extraction.models import InvoiceExtraction
from src.prompts.format_detection import detect_format, format_hints_for


class TestFormatDetection:
    def test_us_format(self):
        result = InvoiceExtraction(currency="USD")
        fmt = detect_format(result)
        assert fmt.number_format == "us"
        assert fmt.tax_term == "sales_tax"

    def test_european_format(self):
        result = InvoiceExtraction(currency="EUR")
        fmt = detect_format(result)
        assert fmt.number_format == "european"
        assert fmt.tax_term == "vat"

    def test_gbp_vat(self):
        result = InvoiceExtraction(currency="GBP")
        fmt = detect_format(result)
        assert fmt.tax_term == "vat"

    def test_aud_gst(self):
        result = InvoiceExtraction(currency="AUD")
        fmt = detect_format(result)
        assert fmt.tax_term == "gst"

    def test_format_hints_european(self):
        result = InvoiceExtraction(currency="EUR")
        fmt = detect_format(result)
        hints = format_hints_for(fmt)
        assert "European" in hints
        assert "VAT" in hints

    def test_format_hints_none(self):
        assert format_hints_for(None) == ""
