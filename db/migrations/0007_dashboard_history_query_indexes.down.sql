BEGIN;

DROP INDEX IF EXISTS idx_processing_jobs_invoice_created_at_id_desc;
DROP INDEX IF EXISTS idx_processing_jobs_status_created_at_id_desc;
DROP INDEX IF EXISTS idx_processing_jobs_created_at_id_desc;
DROP INDEX IF EXISTS idx_invoices_org_duplicate_status;
DROP INDEX IF EXISTS idx_invoices_org_uploaded_at_id_desc;

COMMIT;
