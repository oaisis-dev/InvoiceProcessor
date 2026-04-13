-- ============================================================================
-- 0049: Inbox enhancements — blocklist table, expanded ingestion columns/statuses
-- ============================================================================

-- 1. email_blocklist table
CREATE TABLE IF NOT EXISTS email_blocklist (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      text NOT NULL,
  type        text NOT NULL CHECK (type IN ('email', 'domain')),
  value       text NOT NULL,
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, type, value)
);

-- RLS
ALTER TABLE email_blocklist ENABLE ROW LEVEL SECURITY;

CREATE POLICY email_blocklist_org_read ON email_blocklist
  FOR SELECT USING (org_id = current_setting('app.current_org_id', true));

CREATE POLICY email_blocklist_org_write ON email_blocklist
  FOR ALL USING (org_id = current_setting('app.current_org_id', true));

-- Index for quick lookups
CREATE INDEX idx_email_blocklist_org ON email_blocklist (org_id);

-- 2. Expand email_ingestions with new columns for upload support + richer metadata
ALTER TABLE email_ingestions
  ADD COLUMN IF NOT EXISTS source       text NOT NULL DEFAULT 'email'
    CHECK (source IN ('email', 'upload')),
  ADD COLUMN IF NOT EXISTS display_name text,
  ADD COLUMN IF NOT EXISTS amount       numeric(12, 2),
  ADD COLUMN IF NOT EXISTS currency     text,
  ADD COLUMN IF NOT EXISTS file_path    text[],
  ADD COLUMN IF NOT EXISTS content_type text,
  ADD COLUMN IF NOT EXISTS website      text;

-- 3. Expand status check to include new values.
-- Drop the old check constraint if it exists and recreate with expanded values.
-- (Constraint name may vary — use a DO block to handle gracefully.)
DO $$
BEGIN
  -- Try to drop any existing status check constraint
  BEGIN
    ALTER TABLE email_ingestions DROP CONSTRAINT IF EXISTS email_ingestions_status_check;
  EXCEPTION WHEN undefined_object THEN
    NULL;
  END;

  -- Add expanded check
  ALTER TABLE email_ingestions
    ADD CONSTRAINT email_ingestions_status_check
    CHECK (status IN ('received', 'processing', 'completed', 'failed', 'pending', 'other'));
END $$;

-- 4. Index for cursor-based pagination
CREATE INDEX IF NOT EXISTS idx_email_ingestions_cursor
  ON email_ingestions (org_id, created_at DESC, id DESC);

-- 5. Index for status filtering
CREATE INDEX IF NOT EXISTS idx_email_ingestions_status
  ON email_ingestions (org_id, status);
