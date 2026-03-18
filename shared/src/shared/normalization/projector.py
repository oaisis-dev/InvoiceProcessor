"""Projector -- extract promoted columns from normalized document JSON.

Maps specific fields from the normalized_document into flat columns
on the invoice record (subtotal_amount, tax_amount_total, etc.).
"""

from __future__ import annotations

from typing import Any

# Mapping: promoted column name -> (section_type, field_key)
_PROMOTED_COLUMNS: dict[str, tuple[str, str]] = {
    "invoice_number": ("header", "invoice_number"),
    "invoice_date": ("header", "invoice_date"),
    "vendor_name": ("header", "vendor_name"),
    "currency": ("header", "currency"),
    "total_amount": ("summary", "total_amount"),
    "subtotal_amount": ("summary", "subtotal_amount"),
    "tax_amount_total": ("summary", "tax_amount"),
    "freight_amount": ("summary", "freight_amount"),
    "shipping_amount": ("summary", "shipping_amount"),
    "discount_amount": ("summary", "discount_amount"),
}


class Projector:
    """Extract promoted columns from a normalized document."""

    @staticmethod
    def project(normalized_document: dict[str, Any]) -> dict[str, Any]:
        """Extract promoted columns from the normalized document.

        The normalized_document is structured as:
        {
            "header": {"invoice_number": "INV-001", "invoice_date": "2026-01-15", ...},
            "line_items": [...],
            "summary": {"total_amount": 1234.56, ...}
        }

        Returns a flat dict of promoted column name -> value.
        """
        promoted: dict[str, Any] = {}

        for col_name, (section, field_key) in _PROMOTED_COLUMNS.items():
            section_data = normalized_document.get(section, {})
            if isinstance(section_data, dict):
                value = section_data.get(field_key)
                if value is not None:
                    promoted[col_name] = _coerce_for_column(col_name, value)

        return promoted


def _coerce_for_column(col_name: str, value: Any) -> Any:
    """Coerce a value to the appropriate type for its promoted column."""
    if value is None:
        return None

    # Numeric columns
    if col_name in (
        "total_amount",
        "subtotal_amount",
        "tax_amount_total",
        "freight_amount",
        "shipping_amount",
        "discount_amount",
    ):
        if isinstance(value, (int, float)):
            return round(float(value), 2)
        try:
            return round(float(str(value).replace(",", "")), 2)
        except (ValueError, TypeError):
            return None

    return value
