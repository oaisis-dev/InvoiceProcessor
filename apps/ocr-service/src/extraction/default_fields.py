"""Baked-in canonical field spec list (Mode A default).

Used whenever a request omits `canonical_fields`. Covers the common
restaurant / retail invoice shape with rich alias lists so Gemini maps
vendor-specific printed labels to canonical keys without the caller
having to enumerate them per-request.

Callers who need org-specific fields (e.g. "Driver Route Code",
"Delivery Window") still send their own `canonical_fields` and this
default is ignored. The worker-invoice service, which merges
`system_canonical_fields ∪ org_canonical_fields` on its side, is
unaffected — it always sends an explicit list.
"""

from __future__ import annotations

from src.extraction.models import CanonicalFieldSpec


def _spec(
    field_key: str,
    display_name: str,
    section_type: str,
    data_type: str,
    aliases: list[str],
    is_critical: bool = False,
) -> CanonicalFieldSpec:
    return CanonicalFieldSpec(
        field_key=field_key,
        display_name=display_name,
        section_type=section_type,  # type: ignore[arg-type]
        data_type=data_type,  # type: ignore[arg-type]
        aliases=aliases,
        is_critical=is_critical,
    )


DEFAULT_CANONICAL_FIELDS: list[CanonicalFieldSpec] = [
    # --- Header ---
    _spec(
        "invoice_number", "Invoice Number", "header", "text",
        aliases=["Invoice #", "Invoice No.", "Invoice No", "Invoice Number",
                 "Bill No.", "Bill Number", "Reference", "Ref", "Doc #",
                 "Document No.", "Facture N°"],
        is_critical=True,
    ),
    _spec(
        "invoice_date", "Invoice Date", "header", "date",
        aliases=["Invoice Date", "Date", "Date of Issue", "Issue Date",
                 "Date de facturation", "Bill Date", "Document Date"],
        is_critical=True,
    ),
    _spec(
        "due_date", "Due Date", "header", "date",
        aliases=["Due Date", "Payment Due", "Due", "Date Due",
                 "Payment Due Date", "Échéance"],
    ),
    _spec(
        "vendor_name", "Vendor", "header", "text",
        aliases=["From", "Sold By", "Supplier", "Vendor", "Seller",
                 "Fournisseur", "Remit To"],
        is_critical=True,
    ),
    _spec(
        "vendor_address", "Vendor Address", "header", "text",
        aliases=["From", "Vendor Address", "Supplier Address", "Remit To",
                 "Ship From"],
    ),
    _spec(
        "vendor_phone", "Vendor Phone", "header", "text",
        aliases=["Phone", "Tel", "Telephone", "Contact"],
    ),
    _spec(
        "vendor_email", "Vendor Email", "header", "text",
        aliases=["Email", "E-mail", "Contact Email"],
    ),
    _spec(
        "customer_name", "Customer", "header", "text",
        aliases=["Bill To", "Bill-To", "Sold To", "Ship To", "Customer",
                 "Buyer", "Client"],
    ),
    _spec(
        "customer_address", "Customer Address", "header", "text",
        aliases=["Bill To", "Ship To", "Delivery Address",
                 "Customer Address"],
    ),
    _spec(
        "currency", "Currency", "header", "text",
        aliases=["Currency", "CUR"],
        is_critical=True,
    ),
    _spec(
        "payment_terms", "Payment Terms", "header", "text",
        aliases=["Terms", "Payment Terms", "Net", "Conditions"],
    ),
    _spec(
        "purchase_order_number", "PO Number", "header", "text",
        aliases=["PO #", "PO No.", "Purchase Order", "PO Number",
                 "P.O.", "Order #", "Customer PO"],
    ),
    # --- Summary ---
    _spec(
        "subtotal_amount", "Subtotal", "summary", "currency_amount",
        aliases=["Subtotal", "Sub-Total", "Sub Total", "Net", "Net Amount",
                 "Total HT", "Pre-Tax Total"],
    ),
    _spec(
        "tax_amount", "Tax", "summary", "currency_amount",
        aliases=["Tax", "Sales Tax", "Tax Amount", "VAT", "TVA", "GST",
                 "HST", "MwSt", "IVA", "BTW"],
    ),
    _spec(
        "tax_rate", "Tax Rate", "summary", "number",
        aliases=["Tax Rate", "Tax %", "VAT Rate", "GST Rate"],
    ),
    _spec(
        "total_amount", "Total", "summary", "currency_amount",
        aliases=["Total", "Total Due", "Amount Due", "Grand Total",
                 "Balance Due", "Total TTC", "Net Payable", "Total Amount"],
        is_critical=True,
    ),
    # --- Line items ---
    _spec(
        "description", "Description", "line_item", "text",
        aliases=["Description", "Item", "Product", "Product Name",
                 "Item Description", "Details"],
    ),
    _spec(
        "quantity", "Qty", "line_item", "number",
        aliases=["Qty", "Quantity", "Units", "Count", "Quantity Ordered"],
    ),
    _spec(
        "unit_price", "Unit Price", "line_item", "currency_amount",
        aliases=["Unit Price", "Price", "Rate", "Per Unit", "Unit Cost",
                 "Price / Unit"],
    ),
    _spec(
        "extended_price", "Extended Price", "line_item", "currency_amount",
        aliases=["Amount", "Total", "Extension", "Extended", "Line Total",
                 "Extended Price", "Subtotal"],
    ),
    _spec(
        "unit", "Unit", "line_item", "text",
        aliases=["Unit", "UOM", "U/M", "Pack", "Pack Size"],
    ),
    _spec(
        "item_code", "Item Code", "line_item", "text",
        aliases=["Item #", "SKU", "Product Code", "Item Code", "Part #",
                 "Catalog #"],
    ),
]
