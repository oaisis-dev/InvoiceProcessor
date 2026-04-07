BEGIN;

-- Reverse of 0002_add_workers_schema.up.sql (in reverse order)

-- RPC functions + partial unique index
DROP FUNCTION IF EXISTS acquire_processing_lock(UUID, INTEGER);
DROP INDEX IF EXISTS idx_processing_jobs_active_lock;
DROP FUNCTION IF EXISTS upsert_line_items(UUID, JSONB);

-- RLS policies
DROP POLICY IF EXISTS email_attachments_write_org_scope ON email_attachments;
DROP POLICY IF EXISTS email_attachments_select_org_scope ON email_attachments;
DROP POLICY IF EXISTS email_ingestions_write_org_scope ON email_ingestions;
DROP POLICY IF EXISTS email_ingestions_select_org_scope ON email_ingestions;

-- Triggers
DROP TRIGGER IF EXISTS trg_email_attachments_set_updated_at ON email_attachments;
DROP TRIGGER IF EXISTS trg_email_ingestions_set_updated_at ON email_ingestions;

-- Tables (attachments first due to FK)
DROP TABLE IF EXISTS email_attachments;
DROP TABLE IF EXISTS email_ingestions;

-- Column
ALTER TABLE invoices DROP COLUMN IF EXISTS progress;

COMMIT;
