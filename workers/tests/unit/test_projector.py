"""Tests for Projector -- promoted column extraction and type coercion."""


from shared.normalization.projector import Projector


class TestBasicProjection:
    def test_extracts_header_fields(self):
        doc = {
            "header": {
                "invoice_number": "INV-001",
                "invoice_date": "2026-01-15",
                "vendor_name": "Sysco",
                "currency": "USD",
            },
            "line_items": [],
            "summary": {},
        }
        promoted = Projector.project(doc)
        assert promoted["invoice_number"] == "INV-001"
        assert promoted["invoice_date"] == "2026-01-15"
        assert promoted["vendor_name"] == "Sysco"
        assert promoted["currency"] == "USD"

    def test_extracts_summary_fields(self):
        doc = {
            "header": {},
            "line_items": [],
            "summary": {
                "total_amount": 1234.56,
                "subtotal_amount": 1100.00,
                "tax_amount": 134.56,
            },
        }
        promoted = Projector.project(doc)
        assert promoted["total_amount"] == 1234.56
        assert promoted["subtotal_amount"] == 1100.00
        assert promoted["tax_amount_total"] == 134.56

    def test_missing_sections_returns_empty(self):
        promoted = Projector.project({})
        assert promoted == {}

    def test_none_values_excluded(self):
        doc = {
            "header": {"invoice_number": None, "vendor_name": "Sysco"},
            "summary": {},
        }
        promoted = Projector.project(doc)
        assert "invoice_number" not in promoted
        assert promoted["vendor_name"] == "Sysco"


class TestNumericCoercion:
    def test_float_rounded_to_2_decimals(self):
        doc = {"header": {}, "summary": {"total_amount": 1234.5678}}
        promoted = Projector.project(doc)
        assert promoted["total_amount"] == 1234.57

    def test_integer_coerced_to_float(self):
        doc = {"header": {}, "summary": {"total_amount": 1234}}
        promoted = Projector.project(doc)
        assert promoted["total_amount"] == 1234.0

    def test_string_numeric_coerced(self):
        doc = {"header": {}, "summary": {"total_amount": "1,234.56"}}
        promoted = Projector.project(doc)
        assert promoted["total_amount"] == 1234.56

    def test_invalid_string_returns_none(self):
        doc = {"header": {}, "summary": {"total_amount": "not-a-number"}}
        promoted = Projector.project(doc)
        assert promoted["total_amount"] is None

    def test_all_numeric_columns_coerced(self):
        doc = {
            "header": {},
            "summary": {
                "total_amount": 100.0,
                "subtotal_amount": 90.0,
                "tax_amount": 10.0,
                "freight_amount": 5.0,
                "shipping_amount": 3.0,
                "discount_amount": 2.0,
            },
        }
        promoted = Projector.project(doc)
        assert promoted["total_amount"] == 100.0
        assert promoted["subtotal_amount"] == 90.0
        assert promoted["tax_amount_total"] == 10.0
        assert promoted["freight_amount"] == 5.0
        assert promoted["shipping_amount"] == 3.0
        assert promoted["discount_amount"] == 2.0


class TestNonDictSections:
    def test_non_dict_header_ignored(self):
        doc = {"header": "not a dict", "summary": {"total_amount": 100.0}}
        promoted = Projector.project(doc)
        assert "invoice_number" not in promoted
        assert promoted["total_amount"] == 100.0

    def test_non_dict_summary_ignored(self):
        doc = {"header": {"invoice_number": "INV-1"}, "summary": [1, 2, 3]}
        promoted = Projector.project(doc)
        assert promoted["invoice_number"] == "INV-1"
        assert "total_amount" not in promoted
