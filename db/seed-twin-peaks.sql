-- =============================================================================
-- Seed Script: Twin Peaks Restaurant Group
--
-- Mock data for Invoice Intelligence MVP development and demo.
-- Run AFTER schema migrations and RLS policies are in place.
--
-- Data shape:
--   1 org (Twin Peaks) → 3 locations → 2 users
--   12 invoices: 6 web_upload + 6 email
--   3 vendors: Sysco, US Foods, Ben E. Keith
--   3 vendor rules with approved emails
--   3 email ingestions (one per vendor) with 2 attachments each
--   Processing jobs for completed + failed invoices
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Organization
-- ---------------------------------------------------------------------------
INSERT INTO organizations (id, name, slug, settings)
VALUES (
  'a0000000-0000-4000-8000-000000000001'::uuid,
  'Twin Peaks Restaurant Group',
  'twin-peaks',
  '{"default_export_format": "xlsx", "auto_approve_threshold": 0.95}'::jsonb
)
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Locations
-- ---------------------------------------------------------------------------
INSERT INTO locations (id, org_id, name, address) VALUES
  ('b0000000-0000-4000-8000-000000000001'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'Twin Peaks - Frisco', '3401 Preston Rd, Frisco, TX 75034'),
  ('b0000000-0000-4000-8000-000000000002'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'Twin Peaks - Plano', '8000 Coit Rd, Plano, TX 75025'),
  ('b0000000-0000-4000-8000-000000000003'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'Twin Peaks - Allen', '190 E Stacy Rd, Allen, TX 75002')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Users
--    external_id is NULL until the user signs in via Clerk and the webhook links them.
-- ---------------------------------------------------------------------------
INSERT INTO users (id, org_id, email, display_name, role, external_id) VALUES
  ('c0000000-0000-4000-8000-000000000001'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'admin@twinpeaks.example.com', 'Dale Cooper', 'admin', 'placeholder_admin'),
  ('c0000000-0000-4000-8000-000000000002'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'staff@twinpeaks.example.com', 'Audrey Horne', 'staff', 'placeholder_staff')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. Vendor Rules
--    Schema columns: vendor_name, is_active, field_mappings, category_overrides, approved_emails
-- ---------------------------------------------------------------------------
INSERT INTO vendor_rules (org_id, vendor_name, is_active, field_mappings, category_overrides, approved_emails) VALUES
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'Sysco%', true,
   '{"item_code": "product_id", "description": "product_name"}'::jsonb,
   '{"default_category": "Produce", "default_account": 5100, "default_sub_account": 10}'::jsonb,
   ARRAY['vendor@sysco.com', 'invoices@sysco.com']),
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'US Foods%', true,
   '{"item_code": "sku", "unit": "uom"}'::jsonb,
   '{"default_category": "Meat", "default_account": 5200, "default_sub_account": 20}'::jsonb,
   ARRAY['ap@usfoods.com']),
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'Ben E. Keith%', true,
   '{}'::jsonb,
   '{"default_category": "Beverages", "default_account": 5300, "default_sub_account": 30}'::jsonb,
   ARRAY['billing@benekeith.com']);

-- ---------------------------------------------------------------------------
-- 5. Invoices — Web Uploads (6)
--    Removed: due_date, subtotal, tax_amount (not in schema)
--    Renamed: confidence → confidence_scores
--    Fixed statuses: needs_manual_review → ready_for_review, pushed_to_excel → exported
-- ---------------------------------------------------------------------------
INSERT INTO invoices (id, org_id, location_id, source, status, progress, vendor_name, invoice_number, invoice_date, total_amount, original_filename, stored_path, confidence_scores, created_at) VALUES
  -- Approved
  ('d0000000-0000-4000-8000-000000000001'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'b0000000-0000-4000-8000-000000000001'::uuid,
   'web_upload', 'approved', 100, 'Sysco Corporation', 'SYS-2026-0142', '2026-01-10', 4287.50,
   'sysco-jan-10.pdf', 'invoices/d0000000-0000-4000-8000-000000000001.pdf',
   '{"vendor_name": 0.98, "invoice_number": 0.99, "total_amount": 0.95, "invoice_date": 0.92}'::jsonb,
   NOW() - INTERVAL '28 days'),

  -- Ready for review
  ('d0000000-0000-4000-8000-000000000002'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'b0000000-0000-4000-8000-000000000001'::uuid,
   'web_upload', 'ready_for_review', 100, 'US Foods Inc.', 'USF-88721', '2026-01-15', 6120.75,
   'usfoods-weekly.pdf', 'invoices/d0000000-0000-4000-8000-000000000002.pdf',
   '{"vendor_name": 0.94, "invoice_number": 0.97, "total_amount": 0.88, "invoice_date": 0.91}'::jsonb,
   NOW() - INTERVAL '24 days'),

  -- Processing
  ('d0000000-0000-4000-8000-000000000003'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'b0000000-0000-4000-8000-000000000002'::uuid,
   'web_upload', 'processing', 65, 'Sysco Corporation', 'SYS-2026-0198', '2026-01-22', 3415.00,
   'sysco-jan-22.pdf', 'invoices/d0000000-0000-4000-8000-000000000003.pdf',
   '{"vendor_name": 0.96, "invoice_number": 0.93}'::jsonb,
   NOW() - INTERVAL '17 days'),

  -- Ready for review (low confidence — would have been "needs_manual_review" conceptually)
  ('d0000000-0000-4000-8000-000000000004'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'b0000000-0000-4000-8000-000000000002'::uuid,
   'web_upload', 'ready_for_review', 100, 'Ben E. Keith Company', 'BEK-44201', '2026-01-18', 2890.25,
   'benekeith-delivery.pdf', 'invoices/d0000000-0000-4000-8000-000000000004.pdf',
   '{"vendor_name": 0.72, "invoice_number": 0.45, "total_amount": 0.38, "invoice_date": 0.65}'::jsonb,
   NOW() - INTERVAL '21 days'),

  -- Failed
  ('d0000000-0000-4000-8000-000000000005'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'b0000000-0000-4000-8000-000000000003'::uuid,
   'web_upload', 'failed', 30, NULL, NULL, NULL, NULL,
   'blurry-receipt.pdf', 'invoices/d0000000-0000-4000-8000-000000000005.pdf',
   '{}'::jsonb,
   NOW() - INTERVAL '14 days'),

  -- Exported (was "pushed_to_excel")
  ('d0000000-0000-4000-8000-000000000006'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'b0000000-0000-4000-8000-000000000003'::uuid,
   'web_upload', 'exported', 100, 'US Foods Inc.', 'USF-88650', '2026-01-08', 5540.00,
   'usfoods-jan-08.pdf', 'invoices/d0000000-0000-4000-8000-000000000006.pdf',
   '{"vendor_name": 0.99, "invoice_number": 0.98, "total_amount": 0.97, "invoice_date": 0.96}'::jsonb,
   NOW() - INTERVAL '31 days');

-- ---------------------------------------------------------------------------
-- 6. Invoices — Email Sourced (6)
-- ---------------------------------------------------------------------------
INSERT INTO invoices (id, org_id, location_id, source, status, progress, vendor_name, invoice_number, invoice_date, total_amount, original_filename, stored_path, confidence_scores, created_at) VALUES
  -- Ready for review (from Sysco email)
  ('d0000000-0000-4000-8000-000000000007'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'b0000000-0000-4000-8000-000000000001'::uuid,
   'email', 'ready_for_review', 100, 'Sysco Corporation', 'SYS-2026-0210', '2026-01-25', 5180.00,
   'sysco-inv-001.pdf', 'invoices/d0000000-0000-4000-8000-000000000007.pdf',
   '{"vendor_name": 0.97, "invoice_number": 0.95, "total_amount": 0.91, "invoice_date": 0.89}'::jsonb,
   NOW() - INTERVAL '14 days'),

  -- Processing (from Sysco email)
  ('d0000000-0000-4000-8000-000000000008'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'b0000000-0000-4000-8000-000000000001'::uuid,
   'email', 'processing', 45, 'Sysco Corporation', 'SYS-2026-0211', '2026-01-25', 3920.00,
   'sysco-inv-002.pdf', 'invoices/d0000000-0000-4000-8000-000000000008.pdf',
   '{"vendor_name": 0.96}'::jsonb,
   NOW() - INTERVAL '14 days'),

  -- Approved (from US Foods email)
  ('d0000000-0000-4000-8000-000000000009'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'b0000000-0000-4000-8000-000000000002'::uuid,
   'email', 'approved', 100, 'US Foods Inc.', 'USF-88790', '2026-01-20', 7250.00,
   'usfoods-jan-inv.pdf', 'invoices/d0000000-0000-4000-8000-000000000009.pdf',
   '{"vendor_name": 0.99, "invoice_number": 0.98, "total_amount": 0.96, "invoice_date": 0.94}'::jsonb,
   NOW() - INTERVAL '19 days'),

  -- Ready for review (from US Foods email)
  ('d0000000-0000-4000-8000-00000000000a'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'b0000000-0000-4000-8000-000000000002'::uuid,
   'email', 'ready_for_review', 100, 'US Foods Inc.', 'USF-88791', '2026-01-20', 4380.50,
   'usfoods-jan-inv-2.pdf', 'invoices/d0000000-0000-4000-8000-00000000000a.pdf',
   '{"vendor_name": 0.93, "invoice_number": 0.90, "total_amount": 0.42, "invoice_date": 0.88}'::jsonb,
   NOW() - INTERVAL '19 days'),

  -- Failed (from Ben E. Keith email)
  ('d0000000-0000-4000-8000-00000000000b'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'b0000000-0000-4000-8000-000000000003'::uuid,
   'email', 'failed', 20, 'Ben E. Keith Company', NULL, NULL, NULL,
   'bek-statement.pdf', 'invoices/d0000000-0000-4000-8000-00000000000b.pdf',
   '{}'::jsonb,
   NOW() - INTERVAL '16 days'),

  -- Uploaded (from Ben E. Keith email, not yet processed)
  ('d0000000-0000-4000-8000-00000000000c'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'b0000000-0000-4000-8000-000000000003'::uuid,
   'email', 'uploaded', 0, NULL, NULL, NULL, NULL,
   'bek-jan-delivery.pdf', 'invoices/d0000000-0000-4000-8000-00000000000c.pdf',
   '{}'::jsonb,
   NOW() - INTERVAL '10 days');

-- ---------------------------------------------------------------------------
-- 7. Line Items (for completed/review invoices)
-- ---------------------------------------------------------------------------

-- Invoice 1 (Sysco, approved)
INSERT INTO invoice_line_items (invoice_id, sort_order, quantity, size, unit, description, item_code, unit_price, extended_price, category, account, sub_account) VALUES
  ('d0000000-0000-4000-8000-000000000001'::uuid, 1, 24.000, '50 LB', 'CS', 'Fresh Roma Tomatoes', 'SYS-4421', 42.50, 1020.00, 'Produce', 5100, 10),
  ('d0000000-0000-4000-8000-000000000001'::uuid, 2, 12.000, '10 LB', 'BG', 'Yellow Onions', 'SYS-4108', 18.75, 225.00, 'Produce', 5100, 10),
  ('d0000000-0000-4000-8000-000000000001'::uuid, 3, 8.000,  '5 GAL', 'EA', 'Canola Frying Oil', 'SYS-7890', 52.00, 416.00, 'Cooking Oil', 5100, 20),
  ('d0000000-0000-4000-8000-000000000001'::uuid, 4, 6.000,  '30 LB', 'CS', 'Chicken Wings IQF', 'SYS-6201', 89.50, 537.00, 'Meat', 5200, 10),
  ('d0000000-0000-4000-8000-000000000001'::uuid, 5, 48.000, '12 OZ', 'EA', 'Coors Light Bottles', 'SYS-8810', 1.85, 88.80, 'Beverages', 5300, 10),
  ('d0000000-0000-4000-8000-000000000001'::uuid, 6, 10.000, '1 LB',  'EA', 'Butter Unsalted', 'SYS-3302', 5.25, 52.50, 'Dairy', 5100, 30);

-- Invoice 2 (US Foods, ready for review)
INSERT INTO invoice_line_items (invoice_id, sort_order, quantity, size, unit, description, item_code, unit_price, extended_price, category, account, sub_account) VALUES
  ('d0000000-0000-4000-8000-000000000002'::uuid, 1, 20.000, '10 LB', 'CS', 'Angus Ground Beef 80/20', 'USF-1150', 78.50, 1570.00, 'Meat', 5200, 10),
  ('d0000000-0000-4000-8000-000000000002'::uuid, 2, 15.000, '5 LB',  'BG', 'French Fries Crinkle Cut', 'USF-2290', 12.80, 192.00, 'Frozen', 5100, 40),
  ('d0000000-0000-4000-8000-000000000002'::uuid, 3, 30.000, '16 OZ', 'EA', 'Heinz Ketchup Squeeze', 'USF-3401', 3.45, 103.50, 'Condiments', 5100, 50),
  ('d0000000-0000-4000-8000-000000000002'::uuid, 4, 10.000, '40 LB', 'CS', 'Pork Baby Back Ribs', 'USF-1280', 125.00, 1250.00, 'Meat', 5200, 10),
  ('d0000000-0000-4000-8000-000000000002'::uuid, 5, 5.000,  '1 GAL', 'EA', 'Ranch Dressing Bulk', 'USF-3520', 18.90, 94.50, 'Condiments', 5100, 50);

-- Invoice 7 (Sysco email, ready for review)
INSERT INTO invoice_line_items (invoice_id, sort_order, quantity, size, unit, description, item_code, unit_price, extended_price, category, account, sub_account) VALUES
  ('d0000000-0000-4000-8000-000000000007'::uuid, 1, 18.000, '50 LB', 'CS', 'Russet Potatoes', 'SYS-4050', 35.00, 630.00, 'Produce', 5100, 10),
  ('d0000000-0000-4000-8000-000000000007'::uuid, 2, 10.000, '30 LB', 'CS', 'Boneless Chicken Breast', 'SYS-6100', 95.00, 950.00, 'Meat', 5200, 10),
  ('d0000000-0000-4000-8000-000000000007'::uuid, 3, 36.000, '12 OZ', 'EA', 'Bud Light Bottles', 'SYS-8820', 1.75, 63.00, 'Beverages', 5300, 10),
  ('d0000000-0000-4000-8000-000000000007'::uuid, 4, 8.000,  '5 LB',  'BG', 'Shredded Cheddar', 'SYS-3450', 22.50, 180.00, 'Dairy', 5100, 30);

-- Invoice 9 (US Foods email, approved)
INSERT INTO invoice_line_items (invoice_id, sort_order, quantity, size, unit, description, item_code, unit_price, extended_price, category, account, sub_account) VALUES
  ('d0000000-0000-4000-8000-000000000009'::uuid, 1, 25.000, '10 LB', 'CS', 'Chicken Tenders Breaded', 'USF-1320', 65.00, 1625.00, 'Meat', 5200, 10),
  ('d0000000-0000-4000-8000-000000000009'::uuid, 2, 40.000, '8 CT',  'PK', 'Hamburger Buns Sesame', 'USF-5010', 4.25, 170.00, 'Bakery', 5100, 60),
  ('d0000000-0000-4000-8000-000000000009'::uuid, 3, 12.000, '5 GAL', 'EA', 'Vegetable Oil', 'USF-7100', 48.00, 576.00, 'Cooking Oil', 5100, 20),
  ('d0000000-0000-4000-8000-000000000009'::uuid, 4, 60.000, '16 OZ', 'EA', 'BBQ Sauce Squeeze', 'USF-3450', 3.80, 228.00, 'Condiments', 5100, 50);

-- ---------------------------------------------------------------------------
-- 8. Email Ingestions
-- ---------------------------------------------------------------------------
INSERT INTO email_ingestions (id, org_id, message_id, from_email, subject, status, attachment_count, received_at, processed_at, created_at) VALUES
  -- Sysco email (completed, 2 PDFs)
  ('e0000000-0000-4000-8000-000000000001'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid,
   '<sysco-20260125-001@mail.sysco.com>', 'vendor@sysco.com', 'Invoice Upload - January Week 4',
   'completed', 2, NOW() - INTERVAL '14 days', NOW() - INTERVAL '14 days' + INTERVAL '2 minutes',
   NOW() - INTERVAL '14 days'),

  -- US Foods email (completed, 2 PDFs)
  ('e0000000-0000-4000-8000-000000000002'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid,
   '<usf-20260120-batch@usfoods.com>', 'ap@usfoods.com', 'January Invoices - Twin Peaks',
   'completed', 2, NOW() - INTERVAL '19 days', NOW() - INTERVAL '19 days' + INTERVAL '3 minutes',
   NOW() - INTERVAL '19 days'),

  -- Ben E. Keith email (failed, 2 PDFs but one was a statement)
  ('e0000000-0000-4000-8000-000000000003'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid,
   '<bek-20260123-inv@benekeith.com>', 'billing@benekeith.com', 'Re: Invoice - January Delivery',
   'failed', 2, NOW() - INTERVAL '16 days', NOW() - INTERVAL '16 days' + INTERVAL '1 minute',
   NOW() - INTERVAL '16 days');

-- Update error message for failed email ingestion
UPDATE email_ingestions
SET error_message = 'Processing failed: 1 of 2 attachments could not be processed'
WHERE id = 'e0000000-0000-4000-8000-000000000003'::uuid;

-- ---------------------------------------------------------------------------
-- 9. Email Attachments
-- ---------------------------------------------------------------------------
INSERT INTO email_attachments (id, email_ingestion_id, invoice_id, filename, status, stored_path) VALUES
  -- Sysco email attachments
  ('f0000000-0000-4000-8000-000000000001'::uuid, 'e0000000-0000-4000-8000-000000000001'::uuid,
   'd0000000-0000-4000-8000-000000000007'::uuid, 'sysco-inv-001.pdf', 'queued', 'emails/sysco-inv-001.pdf'),
  ('f0000000-0000-4000-8000-000000000002'::uuid, 'e0000000-0000-4000-8000-000000000001'::uuid,
   'd0000000-0000-4000-8000-000000000008'::uuid, 'sysco-inv-002.pdf', 'queued', 'emails/sysco-inv-002.pdf'),

  -- US Foods email attachments
  ('f0000000-0000-4000-8000-000000000003'::uuid, 'e0000000-0000-4000-8000-000000000002'::uuid,
   'd0000000-0000-4000-8000-000000000009'::uuid, 'usfoods-jan-inv.pdf', 'queued', 'emails/usfoods-jan-inv.pdf'),
  ('f0000000-0000-4000-8000-000000000004'::uuid, 'e0000000-0000-4000-8000-000000000002'::uuid,
   'd0000000-0000-4000-8000-00000000000a'::uuid, 'usfoods-jan-inv-2.pdf', 'queued', 'emails/usfoods-jan-inv-2.pdf'),

  -- Ben E. Keith email attachments (one failed, one pending)
  ('f0000000-0000-4000-8000-000000000005'::uuid, 'e0000000-0000-4000-8000-000000000003'::uuid,
   'd0000000-0000-4000-8000-00000000000b'::uuid, 'bek-statement.pdf', 'failed', 'emails/bek-statement.pdf'),
  ('f0000000-0000-4000-8000-000000000006'::uuid, 'e0000000-0000-4000-8000-000000000003'::uuid,
   'd0000000-0000-4000-8000-00000000000c'::uuid, 'bek-jan-delivery.pdf', 'pending', 'emails/bek-jan-delivery.pdf');

-- Update error message for failed attachment
UPDATE email_attachments
SET error_message = 'OCR failed: image quality too low, no text could be extracted'
WHERE id = 'f0000000-0000-4000-8000-000000000005'::uuid;

-- ---------------------------------------------------------------------------
-- 10. Processing Jobs
--     Fixed stage values to match CHECK constraint:
--     'account_mapping' → 'classification' (closest valid stage)
-- ---------------------------------------------------------------------------
INSERT INTO processing_jobs (invoice_id, attempt, status, stage, started_at, completed_at, error_message) VALUES
  -- Invoice 1: completed successfully
  ('d0000000-0000-4000-8000-000000000001'::uuid, 1, 'completed', 'classification',
   NOW() - INTERVAL '28 days', NOW() - INTERVAL '28 days' + INTERVAL '45 seconds', NULL),

  -- Invoice 2: completed successfully
  ('d0000000-0000-4000-8000-000000000002'::uuid, 1, 'completed', 'classification',
   NOW() - INTERVAL '24 days', NOW() - INTERVAL '24 days' + INTERVAL '38 seconds', NULL),

  -- Invoice 3: currently running
  ('d0000000-0000-4000-8000-000000000003'::uuid, 1, 'running', 'extraction',
   NOW() - INTERVAL '2 minutes', NULL, NULL),

  -- Invoice 4: completed (but needs manual review due to low confidence)
  ('d0000000-0000-4000-8000-000000000004'::uuid, 1, 'completed', 'validation',
   NOW() - INTERVAL '21 days', NOW() - INTERVAL '21 days' + INTERVAL '52 seconds', NULL),

  -- Invoice 5: failed on OCR
  ('d0000000-0000-4000-8000-000000000005'::uuid, 1, 'failed', 'ocr',
   NOW() - INTERVAL '14 days', NOW() - INTERVAL '14 days' + INTERVAL '15 seconds',
   'OCR failed: unable to extract text from image. The document may be too blurry or low resolution.'),

  -- Invoice 6: completed
  ('d0000000-0000-4000-8000-000000000006'::uuid, 1, 'completed', 'classification',
   NOW() - INTERVAL '31 days', NOW() - INTERVAL '31 days' + INTERVAL '41 seconds', NULL),

  -- Invoice 7: completed (email-sourced)
  ('d0000000-0000-4000-8000-000000000007'::uuid, 1, 'completed', 'classification',
   NOW() - INTERVAL '14 days', NOW() - INTERVAL '14 days' + INTERVAL '48 seconds', NULL),

  -- Invoice 8: running (email-sourced)
  ('d0000000-0000-4000-8000-000000000008'::uuid, 1, 'running', 'ocr',
   NOW() - INTERVAL '1 minute', NULL, NULL),

  -- Invoice 9: completed (email-sourced)
  ('d0000000-0000-4000-8000-000000000009'::uuid, 1, 'completed', 'classification',
   NOW() - INTERVAL '19 days', NOW() - INTERVAL '19 days' + INTERVAL '44 seconds', NULL),

  -- Invoice 10: completed (email-sourced)
  ('d0000000-0000-4000-8000-00000000000a'::uuid, 1, 'completed', 'validation',
   NOW() - INTERVAL '19 days', NOW() - INTERVAL '19 days' + INTERVAL '50 seconds', NULL),

  -- Invoice 11: failed (email-sourced)
  ('d0000000-0000-4000-8000-00000000000b'::uuid, 1, 'failed', 'ocr',
   NOW() - INTERVAL '16 days', NOW() - INTERVAL '16 days' + INTERVAL '12 seconds',
   'OCR failed: image quality too low, no text could be extracted'),

  -- Invoice 12: not yet processed
  ('d0000000-0000-4000-8000-00000000000c'::uuid, 1, 'pending', NULL,
   NULL, NULL, NULL);

-- ---------------------------------------------------------------------------
-- 11. Audit Logs (for approved/exported invoices)
--     Fixed columns: invoice_id → resource_id, details → changes, added resource_type
-- ---------------------------------------------------------------------------
INSERT INTO audit_logs (org_id, user_id, action, resource_type, resource_id, changes) VALUES
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'c0000000-0000-4000-8000-000000000001'::uuid,
   'approved', 'invoice', 'd0000000-0000-4000-8000-000000000001'::uuid,
   '{"previous_status": "ready_for_review"}'::jsonb),
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'c0000000-0000-4000-8000-000000000001'::uuid,
   'approved', 'invoice', 'd0000000-0000-4000-8000-000000000006'::uuid,
   '{"previous_status": "ready_for_review"}'::jsonb),
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'c0000000-0000-4000-8000-000000000001'::uuid,
   'exported', 'invoice', 'd0000000-0000-4000-8000-000000000006'::uuid,
   '{"format": "xlsx", "filename": "usfoods-jan-08-export.xlsx"}'::jsonb),
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'c0000000-0000-4000-8000-000000000001'::uuid,
   'approved', 'invoice', 'd0000000-0000-4000-8000-000000000009'::uuid,
   '{"previous_status": "ready_for_review"}'::jsonb);

COMMIT;
