BEGIN;

-- Dashboard recent-invoices reads and processed_today aggregates.
CREATE INDEX IF NOT EXISTS idx_invoices_org_uploaded_at_id_desc
  ON invoices (org_id, uploaded_at DESC, id DESC);

-- Dashboard duplicate summary counts.
CREATE INDEX IF NOT EXISTS idx_invoices_org_duplicate_status
  ON invoices (org_id, duplicate_status);

-- Processing history pagination and deterministic ordering paths.
CREATE INDEX IF NOT EXISTS idx_processing_jobs_created_at_id_desc
  ON processing_jobs (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_processing_jobs_status_created_at_id_desc
  ON processing_jobs (status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_processing_jobs_invoice_created_at_id_desc
  ON processing_jobs (invoice_id, created_at DESC, id DESC);

COMMIT;
