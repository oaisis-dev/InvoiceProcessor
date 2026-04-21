-- =============================================================================
-- Local dev seed — populate the 3 existing invoices in Local Test Org with
-- realistic normalized_document.details + line items + a few unbound
-- extra_fields so the review page + Configure Fields sheet have something
-- meaningful to render.
--
-- Safe to re-run: updates flat columns + JSONB in place and does a clean
-- DELETE + INSERT on line items per invoice.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- Invoice 1: Dairyland Produce — $430.50
-- ---------------------------------------------------------------------------

UPDATE public.invoices
SET
  invoice_number = 'DLP-2026-0142',
  invoice_date   = '2026-06-15'::date,
  normalized_document = '{
    "details": {
      "invoice_number":  "DLP-2026-0142",
      "invoice_date":    "2026-06-15",
      "due_date":        "2026-07-15",
      "vendor_name":     "Dairyland Produce",
      "vendor_address":  "1820 Farm Rd, Green Bay, WI 54313",
      "customer_name":   "Acme Restaurant",
      "customer_address":"42 Main St, Austin, TX 78701",
      "currency":        "USD",
      "subtotal_amount": 398.50,
      "tax_amount":      32.00,
      "tax_rate":        8.03,
      "total_amount":    430.50,
      "purchase_order_number": "PO-2026-889",
      "extra_fields": {
        "Driver Name":  "Jamal R.",
        "Delivery Time":"07:15 AM"
      }
    },
    "line_items": [
      {"description": "Strawberries, 8oz flat", "quantity": 24, "unit_price": 3.75,  "extended_price": 90.00,  "unit": "CS", "extra_fields": {}},
      {"description": "Romaine hearts, 12ct",    "quantity": 18, "unit_price": 4.25,  "extended_price": 76.50,  "unit": "CS", "extra_fields": {}},
      {"description": "Tomatoes, vine-ripe 20lb","quantity": 10, "unit_price": 23.20, "extended_price": 232.00, "unit": "CS", "extra_fields": {}}
    ]
  }'::jsonb
WHERE id = '35593d36-ab6a-4b07-b916-713948a78417';

DELETE FROM public.invoice_line_items WHERE invoice_id = '35593d36-ab6a-4b07-b916-713948a78417';
INSERT INTO public.invoice_line_items (invoice_id, sort_order, description, quantity, unit_price, extended_price, unit)
VALUES
  ('35593d36-ab6a-4b07-b916-713948a78417', 0, 'Strawberries, 8oz flat',    24, 3.75,  90.00,  'CS'),
  ('35593d36-ab6a-4b07-b916-713948a78417', 1, 'Romaine hearts, 12ct',      18, 4.25,  76.50,  'CS'),
  ('35593d36-ab6a-4b07-b916-713948a78417', 2, 'Tomatoes, vine-ripe 20lb',  10, 23.20, 232.00, 'CS');

-- ---------------------------------------------------------------------------
-- Invoice 2: Sysco North Texas — $1250.00
-- ---------------------------------------------------------------------------

UPDATE public.invoices
SET
  invoice_number = 'SY-0042-1876',
  invoice_date   = '2026-06-16'::date,
  normalized_document = '{
    "details": {
      "invoice_number":  "SY-0042-1876",
      "invoice_date":    "2026-06-16",
      "due_date":        "2026-07-16",
      "vendor_name":     "Sysco North Texas",
      "vendor_address":  "3815 Frontier Ln, Fort Worth, TX 76140",
      "vendor_phone":    "(817) 555-0193",
      "customer_name":   "Acme Restaurant",
      "customer_address":"42 Main St, Austin, TX 78701",
      "currency":        "USD",
      "subtotal_amount": 1157.40,
      "tax_amount":      92.60,
      "tax_rate":        8.00,
      "total_amount":    1250.00,
      "purchase_order_number": "PO-2026-892",
      "driver_name":     "Sally T.",
      "extra_fields": {
        "Route":    "NTX-17",
        "Pallet #": "PAL-8821"
      }
    },
    "line_items": [
      {"description": "Chicken breast, boneless skinless, 40lb",   "quantity": 6,  "unit_price": 75.20, "extended_price": 451.20, "unit": "CS", "item_code": "CHK-040", "extra_fields": {}},
      {"description": "Ground beef, 80/20, 10lb",                   "quantity": 12, "unit_price": 32.40, "extended_price": 388.80, "unit": "CS", "item_code": "GBF-010", "extra_fields": {}},
      {"description": "Russet potatoes, 50lb",                      "quantity": 4,  "unit_price": 28.90, "extended_price": 115.60, "unit": "BG", "item_code": "PTO-050", "extra_fields": {}},
      {"description": "Onions, yellow, jumbo 25lb",                 "quantity": 6,  "unit_price": 18.30, "extended_price": 109.80, "unit": "BG", "item_code": "ONI-025", "extra_fields": {}},
      {"description": "Olive oil, extra-virgin, 3L",                "quantity": 4,  "unit_price": 23.00, "extended_price": 92.00,  "unit": "EA", "item_code": "OIL-3L",  "extra_fields": {}}
    ]
  }'::jsonb
WHERE id = '910dd581-e2a7-41b3-955e-0582cb7bba43';

DELETE FROM public.invoice_line_items WHERE invoice_id = '910dd581-e2a7-41b3-955e-0582cb7bba43';
INSERT INTO public.invoice_line_items (invoice_id, sort_order, description, quantity, unit_price, extended_price, unit, item_code)
VALUES
  ('910dd581-e2a7-41b3-955e-0582cb7bba43', 0, 'Chicken breast, boneless skinless, 40lb', 6,  75.20, 451.20, 'CS', 'CHK-040'),
  ('910dd581-e2a7-41b3-955e-0582cb7bba43', 1, 'Ground beef, 80/20, 10lb',                 12, 32.40, 388.80, 'CS', 'GBF-010'),
  ('910dd581-e2a7-41b3-955e-0582cb7bba43', 2, 'Russet potatoes, 50lb',                    4,  28.90, 115.60, 'BG', 'PTO-050'),
  ('910dd581-e2a7-41b3-955e-0582cb7bba43', 3, 'Onions, yellow, jumbo 25lb',               6,  18.30, 109.80, 'BG', 'ONI-025'),
  ('910dd581-e2a7-41b3-955e-0582cb7bba43', 4, 'Olive oil, extra-virgin, 3L',              4,  23.00, 92.00,  'EA', 'OIL-3L');

-- ---------------------------------------------------------------------------
-- Invoice 3: Acme Foods — $199.99
-- ---------------------------------------------------------------------------

UPDATE public.invoices
SET
  invoice_number = 'AF-886',
  invoice_date   = '2026-06-17'::date,
  normalized_document = '{
    "details": {
      "invoice_number":  "AF-886",
      "invoice_date":    "2026-06-17",
      "vendor_name":     "Acme Foods",
      "vendor_address":  "500 Wholesale Dr, Chicago, IL 60607",
      "customer_name":   "Acme Restaurant",
      "currency":        "USD",
      "subtotal_amount": 185.17,
      "tax_amount":      14.82,
      "tax_rate":        8.00,
      "total_amount":    199.99,
      "extra_fields": {
        "Account #":      "A-2099",
        "Warehouse":      "Midwest-03",
        "Printed Date":   "06/17/26"
      }
    },
    "line_items": [
      {"description": "Coffee, dark roast whole bean, 5lb", "quantity": 3, "unit_price": 38.50, "extended_price": 115.50, "unit": "BG", "extra_fields": {}},
      {"description": "Sugar, granulated, 25lb",             "quantity": 2, "unit_price": 34.84, "extended_price": 69.67,  "unit": "BG", "extra_fields": {}}
    ]
  }'::jsonb
WHERE id = '2643c9c7-879e-4608-b76b-570635352c92';

DELETE FROM public.invoice_line_items WHERE invoice_id = '2643c9c7-879e-4608-b76b-570635352c92';
INSERT INTO public.invoice_line_items (invoice_id, sort_order, description, quantity, unit_price, extended_price, unit)
VALUES
  ('2643c9c7-879e-4608-b76b-570635352c92', 0, 'Coffee, dark roast whole bean, 5lb', 3, 38.50, 115.50, 'BG'),
  ('2643c9c7-879e-4608-b76b-570635352c92', 1, 'Sugar, granulated, 25lb',             2, 34.84, 69.67,  'BG');

COMMIT;

-- Verify:
SELECT
  i.id,
  i.vendor_name,
  i.invoice_number,
  i.invoice_date,
  i.total_amount,
  (i.normalized_document -> 'details' ->> 'driver_name')              AS driver_name_bound,
  jsonb_object_keys(i.normalized_document -> 'details' -> 'extra_fields') AS unbound_label,
  (SELECT COUNT(*) FROM invoice_line_items l WHERE l.invoice_id = i.id) AS line_count
FROM invoices i
WHERE i.org_id = '00000000-0000-0000-0000-000000000001'
ORDER BY i.invoice_date;
