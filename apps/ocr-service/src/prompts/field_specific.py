"""Per-field focused extraction prompts for Pass 3 re-extraction."""

from __future__ import annotations

from pydantic import BaseModel

# Canonical field keys the engine will retry via single-value Gemini calls
# when Pass 1 (and optional Pass 2) leaves them missing or invalid. Order
# is irrelevant — the engine intersects this set with the worker's
# `field_specs` so retries only fire for fields the org actually tracks.
CRITICAL_FIELD_KEYS: list[str] = [
    "total_amount",
    "currency",
    "vendor_name",
    "invoice_number",
    "invoice_date",
    "subtotal_amount",
    "tax_amount",
]


# --- Single-value wrapper schemas for field-specific extraction ---


class SingleFloat(BaseModel):
    value: float | None = None


class SingleString(BaseModel):
    value: str | None = None


# --- Field-specific prompt templates (plain strings with {text} placeholder) ---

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
