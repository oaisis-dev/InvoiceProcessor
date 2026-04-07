-- ============================================================================
-- 0051 (down): Remove classification fields from email_attachments
-- ============================================================================

ALTER TABLE email_attachments
  DROP COLUMN IF EXISTS vendor_name,
  DROP COLUMN IF EXISTS amount,
  DROP COLUMN IF EXISTS currency,
  DROP COLUMN IF EXISTS invoice_date,
  DROP COLUMN IF EXISTS invoice_number,
  DROP COLUMN IF EXISTS is_invoice;
