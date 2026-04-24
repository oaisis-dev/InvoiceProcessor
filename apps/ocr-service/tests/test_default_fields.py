"""Tests for the baked-in DEFAULT_CANONICAL_FIELDS spec list."""

from src.extraction.default_fields import DEFAULT_CANONICAL_FIELDS
from src.extraction.models import build_canonical_extraction_model


class TestDefaultFields:
    def test_has_core_header_fields(self):
        keys = {s.field_key for s in DEFAULT_CANONICAL_FIELDS}
        for expected in (
            "invoice_number", "invoice_date", "vendor_name",
            "vendor_address", "vendor_email", "customer_name",
            "customer_address", "total_amount", "subtotal_amount",
            "tax_amount", "currency",
        ):
            assert expected in keys, f"missing default field {expected}"

    def test_line_item_fields_present(self):
        section_items = [
            s for s in DEFAULT_CANONICAL_FIELDS if s.section_type == "line_item"
        ]
        keys = {s.field_key for s in section_items}
        for expected in ("description", "quantity", "unit_price", "extended_price"):
            assert expected in keys

    def test_critical_fields_are_marked(self):
        criticals = {
            s.field_key for s in DEFAULT_CANONICAL_FIELDS if s.is_critical
        }
        # Baseline set a caller would reasonably expect OCR to drive
        # retries on when missing.
        assert "total_amount" in criticals
        assert "vendor_name" in criticals
        assert "invoice_number" in criticals

    def test_aliases_present_for_common_fields(self):
        by_key = {s.field_key: s for s in DEFAULT_CANONICAL_FIELDS}
        assert "Total Due" in by_key["total_amount"].aliases
        assert "Bill To" in by_key["customer_name"].aliases
        assert "VAT" in by_key["tax_amount"].aliases

    def test_builds_dynamic_model_cleanly(self):
        """Sanity check: the default list is usable as a schema source."""
        model = build_canonical_extraction_model(DEFAULT_CANONICAL_FIELDS)
        instance = model.model_validate({})
        dumped = instance.model_dump()
        assert "raw" in dumped
        assert "canonical" in dumped
