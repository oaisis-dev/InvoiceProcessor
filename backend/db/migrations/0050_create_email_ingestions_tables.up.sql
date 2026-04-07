-- ============================================================================
-- 0050: Create email_ingestions and email_attachments tables (if missing)
-- ============================================================================

-- Create email_ingestions if it doesn't exist with all required columns
CREATE TABLE IF NOT EXISTS email_ingestions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           text NOT NULL,
  location_id      text,
  message_id       text,
  from_email       text,
  subject          text,
  status           text NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'processing', 'completed', 'failed', 'pending', 'other')),
  mark_read_status text DEFAULT 'pending',
  mark_read_error  text,
  marked_read_at   timestamptz,
  attachment_count integer NOT NULL DEFAULT 0,
  error_message    text,
  received_at      timestamptz NOT NULL DEFAULT now(),
  processed_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  source           text NOT NULL DEFAULT 'email' CHECK (source IN ('email', 'upload')),
  display_name     text,
  amount           numeric(12, 2),
  currency         text,
  file_path        text[],
  content_type     text,
  website          text
);

-- Add any missing columns to existing table
ALTER TABLE email_ingestions
  ADD COLUMN IF NOT EXISTS mark_read_status text DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS mark_read_error  text,
  ADD COLUMN IF NOT EXISTS marked_read_at   timestamptz,
  ADD COLUMN IF NOT EXISTS attachment_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS received_at      timestamptz DEFAULT now(),
  ADD COLUMN IF NOT EXISTS processed_at     timestamptz,
  ADD COLUMN IF NOT EXISTS error_message    text,
  ADD COLUMN IF NOT EXISTS updated_at       timestamptz DEFAULT now();

-- RLS
ALTER TABLE email_ingestions ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY email_ingestions_org_read ON email_ingestions
    FOR SELECT USING (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE POLICY email_ingestions_org_write ON email_ingestions
    FOR ALL USING (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Create email_attachments if it doesn't exist
CREATE TABLE IF NOT EXISTS email_attachments (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_ingestion_id uuid NOT NULL REFERENCES email_ingestions(id) ON DELETE CASCADE,
  filename           text,
  stored_path        text,
  invoice_id         uuid,
  status             text NOT NULL DEFAULT 'pending',
  error_message      text,
  created_at         timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE email_attachments ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY email_attachments_read ON email_attachments
    FOR SELECT USING (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE POLICY email_attachments_write ON email_attachments
    FOR ALL USING (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Indexes
CREATE INDEX IF NOT EXISTS idx_email_ingestions_cursor
  ON email_ingestions (org_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_email_ingestions_status
  ON email_ingestions (org_id, status);
CREATE INDEX IF NOT EXISTS idx_email_attachments_ingestion
  ON email_attachments (email_ingestion_id);
