-- ============================================================================
-- 0051: Add invoice classification fields to email_attachments
-- ============================================================================

ALTER TABLE email_attachments
  ADD COLUMN IF NOT EXISTS vendor_name    text,
  ADD COLUMN IF NOT EXISTS amount         numeric(12, 2),
  ADD COLUMN IF NOT EXISTS currency       text,
  ADD COLUMN IF NOT EXISTS invoice_date   date,
  ADD COLUMN IF NOT EXISTS invoice_number text,
  ADD COLUMN IF NOT EXISTS is_invoice     boolean DEFAULT true;
