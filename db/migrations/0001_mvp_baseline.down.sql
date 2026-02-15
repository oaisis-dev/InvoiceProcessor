BEGIN;

DROP POLICY IF EXISTS invoice_line_items_write_org_scope ON invoice_line_items;
DROP POLICY IF EXISTS invoice_line_items_select_org_scope ON invoice_line_items;
DROP POLICY IF EXISTS processing_jobs_write_org_scope ON processing_jobs;
DROP POLICY IF EXISTS processing_jobs_select_org_scope ON processing_jobs;
DROP POLICY IF EXISTS audit_logs_write_org_scope ON audit_logs;
DROP POLICY IF EXISTS audit_logs_select_org_scope ON audit_logs;
DROP POLICY IF EXISTS vendor_rules_write_org_scope ON vendor_rules;
DROP POLICY IF EXISTS vendor_rules_select_org_scope ON vendor_rules;
DROP POLICY IF EXISTS invoices_write_org_scope ON invoices;
DROP POLICY IF EXISTS invoices_select_org_scope ON invoices;
DROP POLICY IF EXISTS users_write_org_scope ON users;
DROP POLICY IF EXISTS users_select_org_scope ON users;
DROP POLICY IF EXISTS locations_write_org_scope ON locations;
DROP POLICY IF EXISTS locations_select_org_scope ON locations;

DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS processing_jobs;
DROP TABLE IF EXISTS vendor_rules;
DROP TABLE IF EXISTS invoice_line_items;
DROP TABLE IF EXISTS invoices;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS locations;
DROP TABLE IF EXISTS organizations;

DROP FUNCTION IF EXISTS current_user_org_id();
DROP FUNCTION IF EXISTS set_updated_at();

COMMIT;
