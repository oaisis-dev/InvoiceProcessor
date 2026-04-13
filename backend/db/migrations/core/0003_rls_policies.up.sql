-- 0003_rls_policies.up.sql
-- Enable Row Level Security and create org-scoped policies for all tables.
-- Requires Clerk JWT template "supabase" with an "org_id" claim.

-- 1. Helper functions
CREATE OR REPLACE FUNCTION public.current_user_org_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    (current_setting('request.jwt.claims', true)::jsonb ->> 'org_id')::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_external_id()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT current_setting('request.jwt.claims', true)::jsonb ->> 'sub';
$$;

-- 2. Enable RLS on all tables
ALTER TABLE public.organizations      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.locations          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_line_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.processing_jobs    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_ingestions   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_attachments  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_rules       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs         ENABLE ROW LEVEL SECURITY;

-- 3. organizations
CREATE POLICY "Users can view their own org"
  ON public.organizations FOR SELECT
  USING (id = current_user_org_id());

-- 4. users
CREATE POLICY "Users can view members of their org"
  ON public.users FOR SELECT
  USING (org_id = current_user_org_id());

-- 5. locations
CREATE POLICY "Users can view locations in their org"
  ON public.locations FOR SELECT
  USING (org_id = current_user_org_id());

-- 6. invoices
CREATE POLICY "Users can view invoices in their org"
  ON public.invoices FOR SELECT
  USING (org_id = current_user_org_id());

CREATE POLICY "Users can insert invoices in their org"
  ON public.invoices FOR INSERT
  WITH CHECK (org_id = current_user_org_id());

CREATE POLICY "Users can update invoices in their org"
  ON public.invoices FOR UPDATE
  USING (org_id = current_user_org_id())
  WITH CHECK (org_id = current_user_org_id());

-- 7. invoice_line_items (via invoice's org)
CREATE POLICY "Users can view line items for their org invoices"
  ON public.invoice_line_items FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.invoices
    WHERE invoices.id = invoice_line_items.invoice_id
      AND invoices.org_id = current_user_org_id()
  ));

CREATE POLICY "Users can insert line items for their org invoices"
  ON public.invoice_line_items FOR INSERT
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.invoices
    WHERE invoices.id = invoice_line_items.invoice_id
      AND invoices.org_id = current_user_org_id()
  ));

CREATE POLICY "Users can update line items for their org invoices"
  ON public.invoice_line_items FOR UPDATE
  USING (EXISTS (
    SELECT 1 FROM public.invoices
    WHERE invoices.id = invoice_line_items.invoice_id
      AND invoices.org_id = current_user_org_id()
  ));

-- 8. processing_jobs (via invoice's org)
CREATE POLICY "Users can view processing jobs for their org invoices"
  ON public.processing_jobs FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.invoices
    WHERE invoices.id = processing_jobs.invoice_id
      AND invoices.org_id = current_user_org_id()
  ));

CREATE POLICY "Users can insert processing jobs for their org invoices"
  ON public.processing_jobs FOR INSERT
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.invoices
    WHERE invoices.id = processing_jobs.invoice_id
      AND invoices.org_id = current_user_org_id()
  ));

-- 9. email_ingestions
CREATE POLICY "Users can view email ingestions in their org"
  ON public.email_ingestions FOR SELECT
  USING (org_id = current_user_org_id());

-- 10. email_attachments (via email_ingestion's org)
CREATE POLICY "Users can view email attachments in their org"
  ON public.email_attachments FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.email_ingestions
    WHERE email_ingestions.id = email_attachments.email_ingestion_id
      AND email_ingestions.org_id = current_user_org_id()
  ));

-- 11. vendor_rules (full CRUD)
CREATE POLICY "Users can view vendor rules in their org"
  ON public.vendor_rules FOR SELECT
  USING (org_id = current_user_org_id());

CREATE POLICY "Users can insert vendor rules in their org"
  ON public.vendor_rules FOR INSERT
  WITH CHECK (org_id = current_user_org_id());

CREATE POLICY "Users can update vendor rules in their org"
  ON public.vendor_rules FOR UPDATE
  USING (org_id = current_user_org_id())
  WITH CHECK (org_id = current_user_org_id());

CREATE POLICY "Users can delete vendor rules in their org"
  ON public.vendor_rules FOR DELETE
  USING (org_id = current_user_org_id());

-- 12. audit_logs
CREATE POLICY "Users can view audit logs in their org"
  ON public.audit_logs FOR SELECT
  USING (org_id = current_user_org_id());

CREATE POLICY "Users can insert audit logs in their org"
  ON public.audit_logs FOR INSERT
  WITH CHECK (org_id = current_user_org_id());
