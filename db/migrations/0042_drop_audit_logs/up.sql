-- Drop the audit_logs table. All audit data now lives in activity_events.

BEGIN;

-- Drop RLS policies (from migrations 0001 and 0003)
DROP POLICY IF EXISTS audit_logs_select_org_scope ON public.audit_logs;
DROP POLICY IF EXISTS audit_logs_write_org_scope ON public.audit_logs;
DROP POLICY IF EXISTS "Users can view audit logs in their org" ON public.audit_logs;
DROP POLICY IF EXISTS "Users can insert audit logs in their org" ON public.audit_logs;

-- Drop indexes
DROP INDEX IF EXISTS idx_audit_logs_org_created_at_desc;
DROP INDEX IF EXISTS idx_audit_logs_resource;

-- Drop the table
DROP TABLE IF EXISTS public.audit_logs;

COMMIT;
