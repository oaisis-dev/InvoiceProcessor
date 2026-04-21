"""Phase 7 — field-specific focused prompts for Pass 3 re-extraction.

Each prompt asks Gemini for exactly one canonical field; the response schema
is a simple `{value: ...}` wrapper so the model has a narrow target. Canonical
field_keys (subtotal_amount, tax_amount) align with our seeded canonical_fields.

Pass 3 fires after Pass 1 (or the Pass 1+2 merge) when critical canonical
fields are still missing or invalid. One Gemini call per failing field, all
running in parallel via `asyncio.gather` — much cheaper than another full-
schema retry and often recovers values the wide-schema pass missed.
"""

from __future__ import annotations

from pydantic import BaseModel


class SingleFloat(BaseModel):
    value: float | None = None


class SingleString(BaseModel):
    value: str | None = None


# Field-specific prompt templates. Each must contain a literal `{text}`
# placeholder (str.replace target, not .format — see engine.py for the
# rationale around literal JSON braces in prompts).
FIELD_PROMPTS: dict[str, str] = {
    "total_amount": (
        "Extract ONLY the total amount due from this invoice text. "
        "This is the final amount including all taxes, fees, and discounts. "
        "Look for labels like 'Total', 'Amount Due', 'Total Due', 'Grand Total', "
        "'Balance Due', 'Total TTC'. "
        "Return the numeric value without currency symbols.\n\n"
        "Document:\n{text}"
    ),
    "currency": (
        "Extract ONLY the currency used in this invoice. "
        "Return the 3-letter ISO 4217 code (e.g., USD, EUR, GBP, CAD). "
        "Look for currency symbols ($, €, £), currency codes, or infer from "
        "the vendor's country.\n\n"
        "Document:\n{text}"
    ),
    "vendor_name": (
        "Extract ONLY the vendor/supplier name from this invoice. "
        "This is the company that ISSUED the invoice (not the customer). "
        "Look near the top of the document, in letterhead, or next to "
        "'From:', 'Sold by:', 'Supplier:', 'Vendor:'. "
        "Use the legal company name, not a brand or DBA name.\n\n"
        "Document:\n{text}"
    ),
    "invoice_number": (
        "Extract ONLY the invoice number/identifier from this document. "
        "Look for labels like 'Invoice #', 'Invoice No.', 'Invoice Number', "
        "'Bill No.', 'Reference', 'Facture N°'. "
        "Do NOT return order numbers, PO numbers, or account numbers.\n\n"
        "Document:\n{text}"
    ),
    "invoice_date": (
        "Extract ONLY the invoice issue date from this document. "
        "Return in YYYY-MM-DD format. "
        "Look for 'Invoice Date', 'Date', 'Issue Date', 'Date de facturation'. "
        "Do NOT return the due date, delivery date, or print date.\n\n"
        "Document:\n{text}"
    ),
    "subtotal_amount": (
        "Extract ONLY the pre-tax subtotal from this invoice. "
        "Look for 'Subtotal', 'Sub-Total', 'Total HT', 'Net Amount'. "
        "This should NOT include tax. Return numeric value only.\n\n"
        "Document:\n{text}"
    ),
    "tax_amount": (
        "Extract ONLY the total tax amount from this invoice. "
        "Look for 'Tax', 'Sales Tax', 'VAT', 'TVA', 'MwSt', 'GST', 'IVA'. "
        "Return the total tax amount as a numeric value.\n\n"
        "Document:\n{text}"
    ),
}


FIELD_SCHEMAS: dict[str, type[BaseModel]] = {
    "total_amount": SingleFloat,
    "currency": SingleString,
    "vendor_name": SingleString,
    "invoice_number": SingleString,
    "invoice_date": SingleString,
    "subtotal_amount": SingleFloat,
    "tax_amount": SingleFloat,
}


# Critical fields — missing or invalid values here trigger Pass 3. Must all
# have entries in FIELD_PROMPTS / FIELD_SCHEMAS above.
CRITICAL_FIELD_KEYS: tuple[str, ...] = (
    "total_amount",
    "currency",
    "vendor_name",
    "invoice_date",
    "invoice_number",
)
