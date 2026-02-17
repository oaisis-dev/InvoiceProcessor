BEGIN;

-- ---------------------------------------------------------------------------
-- 1) Drop location-aware policies
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS organizations_update_admin_only ON public.organizations;
DROP POLICY IF EXISTS organizations_select_org_scope ON public.organizations;

DROP POLICY IF EXISTS vendor_rules_select_scoped ON public.vendor_rules;
DROP POLICY IF EXISTS vendor_rules_insert_admin_only ON public.vendor_rules;
DROP POLICY IF EXISTS vendor_rules_update_admin_only ON public.vendor_rules;
DROP POLICY IF EXISTS vendor_rules_delete_admin_only ON public.vendor_rules;

DROP POLICY IF EXISTS invoices_select_scoped ON public.invoices;
DROP POLICY IF EXISTS invoices_insert_scoped ON public.invoices;
DROP POLICY IF EXISTS invoices_update_scoped ON public.invoices;

DROP POLICY IF EXISTS invoice_line_items_select_scoped ON public.invoice_line_items;
DROP POLICY IF EXISTS invoice_line_items_insert_scoped ON public.invoice_line_items;
DROP POLICY IF EXISTS invoice_line_items_update_scoped ON public.invoice_line_items;

DROP POLICY IF EXISTS processing_jobs_select_scoped ON public.processing_jobs;
DROP POLICY IF EXISTS processing_jobs_insert_scoped ON public.processing_jobs;
DROP POLICY IF EXISTS processing_jobs_update_scoped ON public.processing_jobs;
DROP POLICY IF EXISTS processing_jobs_delete_scoped ON public.processing_jobs;

DROP POLICY IF EXISTS email_ingestions_select_scoped ON public.email_ingestions;
DROP POLICY IF EXISTS email_ingestions_insert_scoped ON public.email_ingestions;
DROP POLICY IF EXISTS email_ingestions_update_scoped ON public.email_ingestions;
DROP POLICY IF EXISTS email_ingestions_delete_scoped ON public.email_ingestions;

DROP POLICY IF EXISTS email_attachments_select_scoped ON public.email_attachments;
DROP POLICY IF EXISTS email_attachments_insert_scoped ON public.email_attachments;
DROP POLICY IF EXISTS email_attachments_update_scoped ON public.email_attachments;
DROP POLICY IF EXISTS email_attachments_delete_scoped ON public.email_attachments;

-- ---------------------------------------------------------------------------
-- 2) Restore prior org-scoped policies
-- ---------------------------------------------------------------------------

CREATE POLICY "Users can view their own org"
  ON public.organizations FOR SELECT
  USING (id = current_user_org_id());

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

CREATE POLICY email_ingestions_select_org_scope ON public.email_ingestions
  FOR SELECT
  USING (org_id = current_user_org_id());

CREATE POLICY email_ingestions_write_org_scope ON public.email_ingestions
  FOR ALL
  USING (org_id = current_user_org_id())
  WITH CHECK (org_id = current_user_org_id());

CREATE POLICY email_attachments_select_org_scope ON public.email_attachments
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.email_ingestions ei
      WHERE ei.id = email_attachments.email_ingestion_id
        AND ei.org_id = current_user_org_id()
    )
  );

CREATE POLICY email_attachments_write_org_scope ON public.email_attachments
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.email_ingestions ei
      WHERE ei.id = email_attachments.email_ingestion_id
        AND ei.org_id = current_user_org_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.email_ingestions ei
      WHERE ei.id = email_attachments.email_ingestion_id
        AND ei.org_id = current_user_org_id()
    )
  );

-- ---------------------------------------------------------------------------
-- 3) Restore schema shape
-- ---------------------------------------------------------------------------

DROP INDEX IF EXISTS public.idx_email_ingestions_org_location_message_id_unique;

ALTER TABLE public.email_ingestions
  ADD CONSTRAINT email_ingestions_message_id_key UNIQUE (message_id);

DROP INDEX IF EXISTS public.idx_email_ingestions_location_id;
DROP INDEX IF EXISTS public.idx_invoices_org_location_file_hash_uploaded_at;

ALTER TABLE public.invoices
  DROP COLUMN IF EXISTS file_hash;

ALTER TABLE public.email_ingestions
  DROP COLUMN IF EXISTS location_id;

ALTER TABLE public.locations
  DROP COLUMN IF EXISTS intake_enabled,
  DROP COLUMN IF EXISTS intake_email;

DROP FUNCTION IF EXISTS public.can_access_location(UUID);
DROP FUNCTION IF EXISTS public.current_user_location_id();
DROP FUNCTION IF EXISTS public.current_user_role();

COMMIT;
