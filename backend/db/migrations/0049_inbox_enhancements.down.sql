-- Rollback 0049: Inbox enhancements

DROP INDEX IF EXISTS idx_email_ingestions_status;
DROP INDEX IF EXISTS idx_email_ingestions_cursor;

ALTER TABLE email_ingestions
  DROP COLUMN IF EXISTS website,
  DROP COLUMN IF EXISTS content_type,
  DROP COLUMN IF EXISTS file_path,
  DROP COLUMN IF EXISTS currency,
  DROP COLUMN IF EXISTS amount,
  DROP COLUMN IF EXISTS display_name,
  DROP COLUMN IF EXISTS source;

-- Restore original status constraint
DO $$
BEGIN
  ALTER TABLE email_ingestions DROP CONSTRAINT IF EXISTS email_ingestions_status_check;
  ALTER TABLE email_ingestions
    ADD CONSTRAINT email_ingestions_status_check
    CHECK (status IN ('received', 'processing', 'completed', 'failed'));
EXCEPTION WHEN undefined_object THEN
  NULL;
END $$;

DROP TABLE IF EXISTS email_blocklist;
