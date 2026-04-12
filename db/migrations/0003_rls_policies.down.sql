-- 0003_rls_policies.down.sql
-- Reverses all RLS policies and helper functions.

-- Drop all policies
DROP POLICY IF EXISTS "Users can view their own org" ON public.organizations;
DROP POLICY IF EXISTS "Users can view members of their org" ON public.users;
DROP POLICY IF EXISTS "Users can view locations in their org" ON public.locations;
DROP POLICY IF EXISTS "Users can view invoices in their org" ON public.invoices;
DROP POLICY IF EXISTS "Users can insert invoices in their org" ON public.invoices;
DROP POLICY IF EXISTS "Users can update invoices in their org" ON public.invoices;
DROP POLICY IF EXISTS "Users can view line items for their org invoices" ON public.invoice_line_items;
DROP POLICY IF EXISTS "Users can insert line items for their org invoices" ON public.invoice_line_items;
DROP POLICY IF EXISTS "Users can update line items for their org invoices" ON public.invoice_line_items;
DROP POLICY IF EXISTS "Users can view processing jobs for their org invoices" ON public.processing_jobs;
DROP POLICY IF EXISTS "Users can insert processing jobs for their org invoices" ON public.processing_jobs;
DROP POLICY IF EXISTS "Users can view email ingestions in their org" ON public.email_ingestions;
DROP POLICY IF EXISTS "Users can view email attachments in their org" ON public.email_attachments;
DROP POLICY IF EXISTS "Users can view vendor rules in their org" ON public.vendor_rules;
DROP POLICY IF EXISTS "Users can insert vendor rules in their org" ON public.vendor_rules;
DROP POLICY IF EXISTS "Users can update vendor rules in their org" ON public.vendor_rules;
DROP POLICY IF EXISTS "Users can delete vendor rules in their org" ON public.vendor_rules;
DROP POLICY IF EXISTS "Users can view audit logs in their org" ON public.audit_logs;
DROP POLICY IF EXISTS "Users can insert audit logs in their org" ON public.audit_logs;

-- Disable RLS
ALTER TABLE public.organizations      DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.users              DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.locations          DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices           DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_line_items DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.processing_jobs    DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_ingestions   DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_attachments  DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_rules       DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs         DISABLE ROW LEVEL SECURITY;

-- Drop helper functions
DROP FUNCTION IF EXISTS public.current_user_org_id();
DROP FUNCTION IF EXISTS public.current_user_external_id();
