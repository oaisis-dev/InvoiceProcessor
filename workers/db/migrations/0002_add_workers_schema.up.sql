BEGIN;

-- =============================================================================
-- Migration 0002: Workers schema additions
--
-- Adds support for the processing workers (Cloud Run):
--   1. invoices.progress column for Supabase Realtime progress tracking
--   2. email_ingestions / email_attachments tables for email intake worker
--   3. upsert_line_items() RPC for atomic line item replacement
--   4. acquire_processing_lock() RPC for job locking
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Add progress column to invoices
-- ---------------------------------------------------------------------------
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS progress SMALLINT NOT NULL DEFAULT 0;

-- ---------------------------------------------------------------------------
-- 2. Email ingestions table
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS email_ingestions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    message_id TEXT NOT NULL UNIQUE,
    from_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'received'
        CHECK (status IN ('received', 'processing', 'completed', 'failed')),
    attachment_count INTEGER NOT NULL DEFAULT 0,
    error_message TEXT,
    received_at TIMESTAMPTZ,
    processed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- 3. Email attachments table
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS email_attachments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email_ingestion_id UUID NOT NULL REFERENCES email_ingestions (id) ON DELETE CASCADE,
    invoice_id UUID REFERENCES invoices (id) ON DELETE SET NULL,
    filename TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'queued', 'skipped', 'failed')),
    stored_path TEXT,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- 4. Indexes
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_email_ingestions_org_id ON email_ingestions (org_id);
CREATE INDEX IF NOT EXISTS idx_email_ingestions_status ON email_ingestions (status);

CREATE INDEX IF NOT EXISTS idx_email_attachments_ingestion_id ON email_attachments (email_ingestion_id);
CREATE INDEX IF NOT EXISTS idx_email_attachments_invoice_id ON email_attachments (invoice_id);

-- ---------------------------------------------------------------------------
-- 5. Updated_at triggers (reuses set_updated_at() from 0001)
-- ---------------------------------------------------------------------------
CREATE TRIGGER trg_email_ingestions_set_updated_at
BEFORE UPDATE ON email_ingestions
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_email_attachments_set_updated_at
BEFORE UPDATE ON email_attachments
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- 6. Row Level Security
-- ---------------------------------------------------------------------------

-- email_ingestions: org_id scoped (same pattern as invoices)
ALTER TABLE email_ingestions ENABLE ROW LEVEL SECURITY;

CREATE POLICY email_ingestions_select_org_scope ON email_ingestions
FOR SELECT
USING (org_id = current_user_org_id());

CREATE POLICY email_ingestions_write_org_scope ON email_ingestions
FOR ALL
USING (org_id = current_user_org_id())
WITH CHECK (org_id = current_user_org_id());

-- email_attachments: scoped via join to email_ingestions (same pattern as processing_jobs → invoices)
ALTER TABLE email_attachments ENABLE ROW LEVEL SECURITY;

CREATE POLICY email_attachments_select_org_scope ON email_attachments
FOR SELECT
USING (
    EXISTS (
        SELECT 1 FROM email_ingestions ei
        WHERE ei.id = email_attachments.email_ingestion_id
          AND ei.org_id = current_user_org_id()
    )
);

CREATE POLICY email_attachments_write_org_scope ON email_attachments
FOR ALL
USING (
    EXISTS (
        SELECT 1 FROM email_ingestions ei
        WHERE ei.id = email_attachments.email_ingestion_id
          AND ei.org_id = current_user_org_id()
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM email_ingestions ei
        WHERE ei.id = email_attachments.email_ingestion_id
          AND ei.org_id = current_user_org_id()
    )
);

-- ---------------------------------------------------------------------------
-- 7. RPC: upsert_line_items
--
-- Atomic delete+insert for line items. Called by LineItemRepository.bulk_upsert().
-- Workers pass a JSON array of items; this function replaces all existing items
-- for the given invoice in a single transaction.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION upsert_line_items(
    p_invoice_id UUID,
    p_items JSONB
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_count INTEGER := 0;
BEGIN
    DELETE FROM invoice_line_items WHERE invoice_id = p_invoice_id;

    INSERT INTO invoice_line_items (
        invoice_id, sort_order, quantity, size, unit,
        description, item_code, unit_price, extended_price,
        category, account, sub_account, extra
    )
    SELECT
        p_invoice_id,
        (item->>'sort_order')::SMALLINT,
        NULLIF(item->>'quantity', '')::NUMERIC(10,3),
        item->>'size',
        item->>'unit',
        item->>'description',
        item->>'item_code',
        NULLIF(item->>'unit_price', '')::NUMERIC(12,4),
        NULLIF(item->>'extended_price', '')::NUMERIC(12,2),
        item->>'category',
        NULLIF(item->>'account', '')::INTEGER,
        NULLIF(item->>'sub_account', '')::INTEGER,
        COALESCE(NULLIF(item -> 'extra', 'null'::jsonb), '{}'::jsonb)
    FROM jsonb_array_elements(p_items) AS item;

    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. RPC: acquire_processing_lock
--
-- Atomic lock for processing jobs. Called by
-- ProcessingJobRepository.acquire_lock(). Returns the new job UUID if the
-- lock was acquired, NULL if another job is already running for this invoice.
--
-- Race-condition-safe: uses a partial unique index to ensure only one
-- 'running' job per invoice. Concurrent INSERTs get a unique_violation
-- which is caught and returns NULL.
-- ---------------------------------------------------------------------------

-- Partial unique index: only one running job per invoice at a time
CREATE UNIQUE INDEX IF NOT EXISTS idx_processing_jobs_active_lock
ON processing_jobs (invoice_id) WHERE status = 'running';

CREATE OR REPLACE FUNCTION acquire_processing_lock(
    p_invoice_id UUID,
    p_attempt INTEGER DEFAULT 1
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_job_id UUID;
BEGIN
    INSERT INTO processing_jobs (invoice_id, attempt, status, started_at)
    VALUES (p_invoice_id, p_attempt, 'running', NOW())
    RETURNING id INTO v_job_id;

    RETURN v_job_id;
EXCEPTION
    WHEN unique_violation THEN
        -- Another job is already running for this invoice
        RETURN NULL;
END;
$$;

COMMIT;
