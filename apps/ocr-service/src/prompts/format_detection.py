"""Detect document format from initial extraction results (Midday pattern)."""

from __future__ import annotations

from dataclasses import dataclass

from src.extraction.models import InvoiceExtraction

EUROPEAN_CURRENCIES = {"EUR", "SEK", "DKK", "NOK", "CHF", "PLN", "CZK", "HUF", "RON", "BGN"}
VAT_CURRENCIES = {"EUR", "GBP", "SEK", "DKK", "NOK", "CHF"}
GST_CURRENCIES = {"AUD", "NZD", "SGD", "INR", "MYR"}


@dataclass
class DocumentFormat:
    number_format: str = "us"  # "us" (1,234.56) or "european" (1.234,56)
    date_format: str = "us"  # "us", "european", "iso"
    tax_term: str = "sales_tax"  # "vat", "sales_tax", "gst"
    currency: str | None = None


def detect_format(result: InvoiceExtraction) -> DocumentFormat:
    """Infer document format from extraction results."""
    currency = (result.currency or "").upper()

    # Number format
    number_format = "european" if currency in EUROPEAN_CURRENCIES else "us"

    # Date format
    date_format = "european" if currency in EUROPEAN_CURRENCIES else "us"

    # Tax terminology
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
