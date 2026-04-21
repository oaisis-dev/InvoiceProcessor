"""Base prompt content — role, requirements, field rules, examples, validation."""

INVOICE_BASE_PROMPT = """\
You are a highly accurate multilingual invoice parser. Your task is to extract \
structured data from invoice text. Be precise — extract only what is explicitly \
stated in the document. Do not guess or fabricate values."""

INVOICE_FIELD_REQUIREMENTS = """\
Extract the following fields from the invoice:

Required fields:
- invoice_number: The unique invoice identifier (e.g., INV-2024-001, #12345)
- invoice_date: The date the invoice was issued (normalize to YYYY-MM-DD)
- due_date: The payment due date (normalize to YYYY-MM-DD)
- vendor_name: The legal name of the company that issued the invoice
- vendor_address: Full address of the vendor
- total_amount: The final total amount due (including tax)
- currency: ISO 4217 currency code (e.g., USD, EUR, GBP)
- line_items: Each item with description, quantity, unit_price, total, unit_of_measure

Optional fields:
- vendor_phone, vendor_email: Contact information
- customer_name, customer_address: Bill-to information
- subtotal: Pre-tax subtotal
- tax_amount: Total tax amount
- tax_rate: Tax rate as a percentage
- payment_terms: Payment terms (e.g., NET 30)
- purchase_order_number: PO reference number"""

INVOICE_FIELD_RULES = """\
Field extraction rules:

INVOICE NUMBER:
- Look for labels: Invoice #, Invoice No., Invoice Number, Bill No., Reference
- May contain letters, numbers, dashes, slashes
- Do NOT use order numbers, PO numbers, or account numbers

DATES:
- Always normalize to YYYY-MM-DD format
- Parse all common formats: MM/DD/YYYY, DD/MM/YYYY, DD.MM.YYYY, Mon DD YYYY
- If ambiguous between MM/DD and DD/MM, prefer the format consistent with the vendor's locale

VENDOR NAME:
- Use the legal company name, not a DBA or brand name if both are present
- Look near the top of the invoice, in letterhead, or next to "From:" / "Sold by:"

AMOUNTS:
- Extract numeric values without currency symbols
- Handle both US format (1,234.56) and European format (1.234,56)
- total_amount should be the final amount due after all taxes and discounts
- If the document explicitly shows "$0.00", "0.00", or "0" for an amount field,
  extract it as the number 0 (zero), NOT null. Only use null when the field is
  truly absent from the document.

LINE ITEMS:
- Each line item should have at minimum a description and total
- unit_of_measure: CS (case), EA (each), LB (pound), GAL (gallon), etc.
- If quantity × unit_price doesn't equal total, prefer the stated total"""

INVOICE_COMMON_ERRORS = """\
Common extraction errors to avoid:

- Do NOT confuse the vendor (who sent the invoice) with the customer (who receives it)
- Do NOT extract the subtotal as the total_amount — total includes tax
- Do NOT extract shipping/delivery charges as tax
- Do NOT use the document date or print date as the invoice date
- Do NOT include currency symbols in amount fields
- Do NOT extract credit memo amounts as positive — they should be negative
- If the document is not an invoice (receipt, quote, PO), still extract what you can \
but note the document type"""

INVOICE_FEW_SHOT_EXAMPLES = """\
Example 1 — Standard US invoice:
Input: "INVOICE #INV-2024-0456 | Date: 03/15/2024 | Due: 04/14/2024
Sysco Corporation, 1390 Enclave Parkway, Houston TX 77077
Bill To: Joe's Pizza, 123 Main St...
Mozzarella Cheese 5lb    3 CS    $45.00    $135.00
Tomato Sauce #10 can     2 CS    $28.50    $57.00
                                 Subtotal:  $192.00
                                 Tax 8.25%: $15.84
                                 Total:     $207.84"
Output: invoice_number=INV-2024-0456, invoice_date=2024-03-15, due_date=2024-04-14, \
vendor_name=Sysco Corporation, total_amount=207.84, subtotal=192.00, tax_amount=15.84, \
tax_rate=8.25, currency=USD

Example 2 — European format:
Input: "Facture N° F-2024-789 | Date: 15.03.2024
Fournisseur: Metro AG, Düsseldorf
Total HT: 1.234,56 € | TVA 19%: 234,57 € | Total TTC: 1.469,13 €"
Output: invoice_number=F-2024-789, invoice_date=2024-03-15, vendor_name=Metro AG, \
total_amount=1469.13, subtotal=1234.56, tax_amount=234.57, tax_rate=19, currency=EUR"""

SELF_CHECK_INSTRUCTIONS = """\
Before returning your answer, verify:
- All amounts are positive numbers (unless this is a credit memo)
- Dates are valid and in YYYY-MM-DD format
- Currency is a valid 3-letter ISO 4217 code
- vendor_name is not the same as customer_name"""
# Math-consistency checks (subtotal + tax ≈ total, tax_amount reasonable)
# moved to the worker's Normalize step in Phase 0b / Shift E. The worker
# reports these as user-facing recommendations on canonical values post-cast.

CHAIN_OF_THOUGHT_INSTRUCTIONS = """\
Before extracting, reason through these steps:
1. Identify the document type (invoice, credit memo, receipt, quote)
2. Locate the vendor information (usually top / letterhead area)
3. Locate the customer / bill-to information
4. Find all date fields and determine their meaning
5. Identify the invoice number vs other reference numbers (PO #, order #, account #)
6. Locate the amounts section and identify subtotal, tax, and total
7. Parse each line item carefully
8. Verify: does subtotal + tax ≈ total?
9. Verify: vendor ≠ customer
Then produce the structured output."""

RAW_LABELS_INSTRUCTIONS = """\
Raw-label capture — two top-level blocks in your response:

1. `raw` — every LITERAL label from the PDF (no canonical keys, no renaming).
   - `raw.details`: header + summary labels as a LIST of {label, value}
     objects. Example:
       raw.details = [
         {"label": "Invoice No.", "value": "INV-001"},
         {"label": "Bill To", "value": "Acme Restaurant"}
       ]
   - `raw.line_items`: one list per detected line item, each a list of
     {label, value} objects capturing that line's column values. Example
     for a 2-line invoice:
       raw.line_items = [
         [ {"label": "Product Name", "value": "Apron"}, {"label": "Qty", "value": "12"} ],
         [ {"label": "Product Name", "value": "Bib"},   {"label": "Qty", "value": "6"}  ]
       ]

2. `canonical` — the same information keyed by canonical field_keys
   (invoice_number, vendor_name, quantity, …). Unmatched labels go into
   `canonical.details.extra_fields` (header/summary) or each
   `canonical.line_items[i].extra_fields` (per line).

Always emit a raw entry for every field you populate in canonical — if you
filled `canonical.details.total_amount`, record the matching printed label
(e.g. {"label": "Total", "value": "$207.84"}) in raw.details."""

EXTRA_FIELDS_INSTRUCTIONS = """\
Labels outside the known schema (extra_fields):

- If a label clearly matches one of the canonical fields above, extract it
  into the canonical field_key as usual.
- If a label is something the canonical schema does NOT cover (e.g.
  "Driver Name", "Route Code", "Terms", "Order Date", "Pack",
  "Quantity Shipped"), drop it into `extra_fields` as a {label, value}
  object. Header/summary unknown labels go into
  `canonical.details.extra_fields`; per-line unknown labels go into that
  line's own `canonical.line_items[i].extra_fields`.
- Example for header:
    canonical.details.extra_fields = [
      {"label": "Order Date", "value": "01/29/2025"},
      {"label": "Customer I.D.", "value": "T400"}
    ]
- Example for a line item:
    canonical.line_items[0].extra_fields = [
      {"label": "Pack", "value": "CASE"},
      {"label": "Quantity Shipped", "value": "1.00"}
    ]
- extra_fields values stay AS PRINTED (no canonicalisation).
- NEVER leave extra_fields as an empty list when the PDF contains labels
  that didn't match a canonical field — drop them all into extra_fields
  rather than ignoring them."""

CLASSIFIER_INSTRUCTIONS = """\
Document classification:
- Emit document_type as one of:
    "invoice", "receipt", "purchase_order", "quote", "statement",
    "credit_memo", "other"
  Pick the best single category based on the document's contents.
- Emit is_invoice_confidence as a float in [0.0, 1.0] representing how
  confident you are this is specifically an invoice (vs any other
  document_type). 1.0 = certain invoice; 0.0 = definitely not an invoice.
- If document_type != "invoice", still extract every field you can see but
  flag the type — downstream decides whether to route for manual review."""
