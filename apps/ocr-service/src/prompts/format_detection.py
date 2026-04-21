"""Phase 6 — detect document format from Pass 1 extraction results.

Operates on the dynamic extraction dict (`dyn["canonical"]["details"]`)
— the two-block shape the OCR engine emits.

Pass 2 uses the detected format to seed locale hints in the retry prompt — tells
Gemini "this looks European, expect 1.234,56 and DD/MM/YYYY" so the CoT pass
doesn't re-discover it from scratch.
"""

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


def detect_format(dyn: dict[str, Any] | None) -> DocumentFormat:
    """Infer document format from the Pass 1 dynamic extraction dict.

    Looks up `canonical.details.currency`. When absent or the dict is
    malformed, falls back to a US-format default. Safe to call on a partial
    Pass 1 result (which is exactly when Pass 2 fires).
    """
    currency = ""
    if isinstance(dyn, dict):
        canonical = dyn.get("canonical", {})
        if isinstance(canonical, dict):
            details = canonical.get("details", {})
        else:
            details = {}
        if isinstance(details, dict):
            currency_raw = details.get("currency")
            if isinstance(currency_raw, str):
                currency = currency_raw.upper()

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


def format_hints_for(fmt: DocumentFormat | None) -> str:
    """Render `DocumentFormat` as a prompt paragraph for Pass 2 CoT."""
    if not fmt:
        return ""

    hints: list[str] = []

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
