"""Tests for document format detection on the dynamic extraction shape."""

from src.prompts.format_detection import detect_format, format_hints_for


def _dyn(currency: str | None) -> dict:
    return {
        "raw": {"details": {}, "line_items": []},
        "canonical": {
            "details": {"currency": currency},
            "line_items": [],
            "document_type": "invoice",
            "is_invoice_confidence": 1.0,
        },
    }


class TestFormatDetection:
    def test_us_format(self):
        fmt = detect_format(_dyn("USD"))
        assert fmt.number_format == "us"
        assert fmt.tax_term == "sales_tax"

    def test_european_format(self):
        fmt = detect_format(_dyn("EUR"))
        assert fmt.number_format == "european"
        assert fmt.tax_term == "vat"

    def test_gbp_vat(self):
        fmt = detect_format(_dyn("GBP"))
        assert fmt.tax_term == "vat"

    def test_aud_gst(self):
        fmt = detect_format(_dyn("AUD"))
        assert fmt.tax_term == "gst"

    def test_missing_currency_defaults_us(self):
        fmt = detect_format(_dyn(None))
        assert fmt.number_format == "us"
        assert fmt.tax_term == "sales_tax"

    def test_format_hints_european(self):
        fmt = detect_format(_dyn("EUR"))
        hints = format_hints_for(fmt)
        assert "European" in hints
        assert "VAT" in hints

    def test_format_hints_none(self):
        assert format_hints_for(None) == ""
