"""Detect document format from initial extraction results."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

EUROPEAN_CURRENCIES = {"EUR", "SEK", "DKK", "NOK", "CHF", "PLN", "CZK", "HUF", "RON", "BGN"}
VAT_CURRENCIES = {"EUR", "GBP", "SEK", "DKK", "NOK", "CHF"}
GST_CURRENCIES = {"AUD", "NZD", "SGD", "INR", "MYR"}


@dataclass
class DocumentFormat:
    number_format: str = "us"  # "us" (1,234.56) or "european" (1.234,56)
    date_format: str = "us"  # "us", "european", "iso"
    tax_term: str = "sales_tax"  # "vat", "sales_tax", "gst"
    currency: str | None = None


def detect_format(result: dict[str, Any]) -> DocumentFormat:
    """Infer document format from a dynamic-extraction dict.

    `result` is the engine's `dynamic_result` shape — reads
    `canonical.details.currency` to drive the heuristic. Defaults to US
    formatting when currency is missing.
    """
    currency = (_extract_currency(result) or "").upper()

    number_format = "european" if currency in EUROPEAN_CURRENCIES else "us"
    date_format = "european" if currency in EUROPEAN_CURRENCIES else "us"

    if currency in VAT_CURRENCIES:
        tax_term = "vat"
    elif currency in GST_CURRENCIES:
        tax_term = "gst"
    else:
        tax_term = "sales_tax"

    return DocumentFormat(
        number_format=number_format,
        date_format=date_format,
        tax_term=tax_term,
        currency=currency or None,
    )


def _extract_currency(result: dict[str, Any]) -> str | None:
    """Reach into `canonical.details.currency` from the dynamic shape."""
    if not isinstance(result, dict):
        return None
    canonical = result.get("canonical")
    if not isinstance(canonical, dict):
        return None
    details = canonical.get("details")
    if not isinstance(details, dict):
        return None
    value = details.get("currency")
    return value if isinstance(value, str) else None


def format_hints_for(fmt: DocumentFormat | None) -> str:
    """Generate prompt hints based on detected document format."""
    if not fmt:
        return ""

    hints = []

    if fmt.number_format == "european":
        hints.append(
            "This document uses European number formatting: "
            "periods as thousands separators, commas as decimal separators "
            "(e.g., 1.234,56 means one thousand two hundred thirty-four and 56 cents)."
        )

    if fmt.date_format == "european":
        hints.append(
            "This document likely uses DD/MM/YYYY or DD.MM.YYYY date format."
        )

    if fmt.tax_term == "vat":
        hints.append(
            "This document uses VAT (Value Added Tax). "
            "Look for: TVA, MwSt, IVA, BTW, Moms. "
            "HT = pre-tax, TTC = tax-inclusive."
        )
    elif fmt.tax_term == "gst":
        hints.append(
            "This document uses GST (Goods and Services Tax)."
        )

    return "\n".join(hints)
