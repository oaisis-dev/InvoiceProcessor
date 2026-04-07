BEGIN;

-- ---------------------------------------------------------------------------
-- 1) Location inbox configuration and invoice dedupe hash
-- ---------------------------------------------------------------------------

ALTER TABLE public.locations
  ADD COLUMN IF NOT EXISTS intake_email TEXT,
  ADD COLUMN IF NOT EXISTS intake_enabled BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.email_ingestions
  ADD COLUMN IF NOT EXISTS location_id UUID REFERENCES public.locations(id) ON DELETE SET NULL;

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS file_hash TEXT;

CREATE INDEX IF NOT EXISTS idx_email_ingestions_location_id
  ON public.email_ingestions(location_id);

CREATE INDEX IF NOT EXISTS idx_invoices_org_location_file_hash_uploaded_at
  ON public.invoices(org_id, location_id, file_hash, uploaded_at DESC)
  WHERE file_hash IS NOT NULL;

-- Replace global message-id uniqueness with location-aware uniqueness.
ALTER TABLE public.email_ingestions
  DROP CONSTRAINT IF EXISTS email_ingestions_message_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS idx_email_ingestions_org_location_message_id_unique
  ON public.email_ingestions (
    org_id,
    COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid),
    message_id
  );

-- ---------------------------------------------------------------------------
-- 2) Helper functions for role/location enforcement
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    (
      SELECT u.role
      FROM public.users u
      WHERE u.external_id = public.current_user_external_id()
        AND u.is_active = TRUE
      LIMIT 1
    ),
    'staff'
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_location_id()
RETURNS UUID
LANGUAGE sql
STABLE
AS $$
  SELECT (
    SELECT u.location_id
    FROM public.users u
    WHERE u.external_id = public.current_user_external_id()
      AND u.is_active = TRUE
    LIMIT 1
  );
$$;

CREATE OR REPLACE FUNCTION public.can_access_location(p_location_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
AS $$
  SELECT CASE
    WHEN public.current_user_role() = 'admin' THEN TRUE
    WHEN p_location_id IS NULL THEN FALSE
    ELSE p_location_id = public.current_user_location_id()
  END;
$$;

-- ---------------------------------------------------------------------------
-- 3) Replace org-only policies with role/location-aware policies
-- ---------------------------------------------------------------------------

-- Organizations
DROP POLICY IF EXISTS "Users can view their own org" ON public.organizations;
DROP POLICY IF EXISTS organizations_select_org_scope ON public.organizations;
DROP POLICY IF EXISTS organizations_update_admin_only ON public.organizations;

CREATE POLICY organizations_select_org_scope
  ON public.organizations FOR SELECT
  USING (id = public.current_user_org_id());

CREATE POLICY organizations_update_admin_only
  ON public.organizations FOR UPDATE
  USING (
    id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  )
  WITH CHECK (
    id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  );

-- Vendor rules
DROP POLICY IF EXISTS "Users can view vendor rules in their org" ON public.vendor_rules;
DROP POLICY IF EXISTS "Users can insert vendor rules in their org" ON public.vendor_rules;
DROP POLICY IF EXISTS "Users can update vendor rules in their org" ON public.vendor_rules;
DROP POLICY IF EXISTS "Users can delete vendor rules in their org" ON public.vendor_rules;
DROP POLICY IF EXISTS vendor_rules_select_org_scope ON public.vendor_rules;
DROP POLICY IF EXISTS vendor_rules_write_org_scope ON public.vendor_rules;
DROP POLICY IF EXISTS vendor_rules_select_scoped ON public.vendor_rules;
DROP POLICY IF EXISTS vendor_rules_insert_admin_only ON public.vendor_rules;
DROP POLICY IF EXISTS vendor_rules_update_admin_only ON public.vendor_rules;
DROP POLICY IF EXISTS vendor_rules_delete_admin_only ON public.vendor_rules;

CREATE POLICY vendor_rules_select_scoped
  ON public.vendor_rules FOR SELECT
  USING (org_id = public.current_user_org_id());

CREATE POLICY vendor_rules_insert_admin_only
  ON public.vendor_rules FOR INSERT
  WITH CHECK (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  );

CREATE POLICY vendor_rules_update_admin_only
  ON public.vendor_rules FOR UPDATE
  USING (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  )
  WITH CHECK (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  );

CREATE POLICY vendor_rules_delete_admin_only
  ON public.vendor_rules FOR DELETE
  USING (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  );

-- Invoices
DROP POLICY IF EXISTS "Users can view invoices in their org" ON public.invoices;
DROP POLICY IF EXISTS "Users can insert invoices in their org" ON public.invoices;
DROP POLICY IF EXISTS "Users can update invoices in their org" ON public.invoices;
DROP POLICY IF EXISTS invoices_select_org_scope ON public.invoices;
DROP POLICY IF EXISTS invoices_write_org_scope ON public.invoices;
DROP POLICY IF EXISTS invoices_select_scoped ON public.invoices;
DROP POLICY IF EXISTS invoices_insert_scoped ON public.invoices;
DROP POLICY IF EXISTS invoices_update_scoped ON public.invoices;

CREATE POLICY invoices_select_scoped
  ON public.invoices FOR SELECT
  USING (
    org_id = public.current_user_org_id()
    AND (
      public.current_user_role() = 'admin'
      OR public.can_access_location(location_id)
    )
  );

CREATE POLICY invoices_insert_scoped
  ON public.invoices FOR INSERT
  WITH CHECK (
    org_id = public.current_user_org_id()
    AND (
      public.current_user_role() = 'admin'
      OR public.can_access_location(location_id)
    )
  );

CREATE POLICY invoices_update_scoped
  ON public.invoices FOR UPDATE
  USING (
    org_id = public.current_user_org_id()
    AND (
      public.current_user_role() = 'admin'
      OR public.can_access_location(location_id)
    )
  )
  WITH CHECK (
    org_id = public.current_user_org_id()
    AND (
      public.current_user_role() = 'admin'
      OR public.can_access_location(location_id)
    )
  );

-- Invoice line items
DROP POLICY IF EXISTS "Users can view line items for their org invoices" ON public.invoice_line_items;
DROP POLICY IF EXISTS "Users can insert line items for their org invoices" ON public.invoice_line_items;
DROP POLICY IF EXISTS "Users can update line items for their org invoices" ON public.invoice_line_items;
DROP POLICY IF EXISTS invoice_line_items_select_org_scope ON public.invoice_line_items;
DROP POLICY IF EXISTS invoice_line_items_write_org_scope ON public.invoice_line_items;
DROP POLICY IF EXISTS invoice_line_items_select_scoped ON public.invoice_line_items;
DROP POLICY IF EXISTS invoice_line_items_insert_scoped ON public.invoice_line_items;
DROP POLICY IF EXISTS invoice_line_items_update_scoped ON public.invoice_line_items;

CREATE POLICY invoice_line_items_select_scoped
  ON public.invoice_line_items FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = invoice_line_items.invoice_id
        AND i.org_id = public.current_user_org_id()
        AND (
          public.current_user_role() = 'admin'
          OR public.can_access_location(i.location_id)
        )
    )
  );

CREATE POLICY invoice_line_items_insert_scoped
  ON public.invoice_line_items FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = invoice_line_items.invoice_id
        AND i.org_id = public.current_user_org_id()
        AND (
          public.current_user_role() = 'admin'
          OR public.can_access_location(i.location_id)
        )
    )
  );

CREATE POLICY invoice_line_items_update_scoped
  ON public.invoice_line_items FOR UPDATE
  USING (
    EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = invoice_line_items.invoice_id
        AND i.org_id = public.current_user_org_id()
        AND (
          public.current_user_role() = 'admin'
          OR public.can_access_location(i.location_id)
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = invoice_line_items.invoice_id
        AND i.org_id = public.current_user_org_id()
        AND (
          public.current_user_role() = 'admin'
          OR public.can_access_location(i.location_id)
        )
    )
  );

-- Processing jobs
DROP POLICY IF EXISTS "Users can view processing jobs for their org invoices" ON public.processing_jobs;
DROP POLICY IF EXISTS "Users can insert processing jobs for their org invoices" ON public.processing_jobs;
DROP POLICY IF EXISTS processing_jobs_select_org_scope ON public.processing_jobs;
DROP POLICY IF EXISTS processing_jobs_write_org_scope ON public.processing_jobs;
DROP POLICY IF EXISTS processing_jobs_select_scoped ON public.processing_jobs;
DROP POLICY IF EXISTS processing_jobs_insert_scoped ON public.processing_jobs;
DROP POLICY IF EXISTS processing_jobs_update_scoped ON public.processing_jobs;
DROP POLICY IF EXISTS processing_jobs_delete_scoped ON public.processing_jobs;

CREATE POLICY processing_jobs_select_scoped
  ON public.processing_jobs FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = processing_jobs.invoice_id
        AND i.org_id = public.current_user_org_id()
        AND (
          public.current_user_role() = 'admin'
          OR public.can_access_location(i.location_id)
        )
    )
  );

CREATE POLICY processing_jobs_insert_scoped
  ON public.processing_jobs FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = processing_jobs.invoice_id
        AND i.org_id = public.current_user_org_id()
        AND (
          public.current_user_role() = 'admin'
          OR public.can_access_location(i.location_id)
        )
    )
  );

CREATE POLICY processing_jobs_update_scoped
  ON public.processing_jobs FOR UPDATE
  USING (
    EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = processing_jobs.invoice_id
        AND i.org_id = public.current_user_org_id()
        AND (
          public.current_user_role() = 'admin'
          OR public.can_access_location(i.location_id)
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = processing_jobs.invoice_id
        AND i.org_id = public.current_user_org_id()
        AND (
          public.current_user_role() = 'admin'
          OR public.can_access_location(i.location_id)
        )
    )
  );

CREATE POLICY processing_jobs_delete_scoped
  ON public.processing_jobs FOR DELETE
  USING (
    EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = processing_jobs.invoice_id
        AND i.org_id = public.current_user_org_id()
        AND (
          public.current_user_role() = 'admin'
          OR public.can_access_location(i.location_id)
        )
    )
  );

-- Email ingestions
DROP POLICY IF EXISTS "Users can view email ingestions in their org" ON public.email_ingestions;
DROP POLICY IF EXISTS email_ingestions_select_org_scope ON public.email_ingestions;
DROP POLICY IF EXISTS email_ingestions_write_org_scope ON public.email_ingestions;
DROP POLICY IF EXISTS email_ingestions_select_scoped ON public.email_ingestions;
DROP POLICY IF EXISTS email_ingestions_insert_scoped ON public.email_ingestions;
DROP POLICY IF EXISTS email_ingestions_update_scoped ON public.email_ingestions;
DROP POLICY IF EXISTS email_ingestions_delete_scoped ON public.email_ingestions;

CREATE POLICY email_ingestions_select_scoped
  ON public.email_ingestions FOR SELECT
  USING (
    org_id = public.current_user_org_id()
    AND (
      public.current_user_role() = 'admin'
      OR public.can_access_location(location_id)
    )
  );

CREATE POLICY email_ingestions_insert_scoped
  ON public.email_ingestions FOR INSERT
  WITH CHECK (
    org_id = public.current_user_org_id()
    AND (
      public.current_user_role() = 'admin'
      OR public.can_access_location(location_id)
    )
  );

CREATE POLICY email_ingestions_update_scoped
  ON public.email_ingestions FOR UPDATE
  USING (
    org_id = public.current_user_org_id()
    AND (
      public.current_user_role() = 'admin'
      OR public.can_access_location(location_id)
    )
  )
  WITH CHECK (
    org_id = public.current_user_org_id()
    AND (
      public.current_user_role() = 'admin'
      OR public.can_access_location(location_id)
    )
  );

CREATE POLICY email_ingestions_delete_scoped
  ON public.email_ingestions FOR DELETE
  USING (
    org_id = public.current_user_org_id()
    AND (
      public.current_user_role() = 'admin'
      OR public.can_access_location(location_id)
    )
  );

-- Email attachments (scoped by parent ingestion)
DROP POLICY IF EXISTS "Users can view email attachments in their org" ON public.email_attachments;
DROP POLICY IF EXISTS email_attachments_select_org_scope ON public.email_attachments;
DROP POLICY IF EXISTS email_attachments_write_org_scope ON public.email_attachments;
DROP POLICY IF EXISTS email_attachments_select_scoped ON public.email_attachments;
DROP POLICY IF EXISTS email_attachments_insert_scoped ON public.email_attachments;
DROP POLICY IF EXISTS email_attachments_update_scoped ON public.email_attachments;
DROP POLICY IF EXISTS email_attachments_delete_scoped ON public.email_attachments;

CREATE POLICY email_attachments_select_scoped
  ON public.email_attachments FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.email_ingestions ei
      WHERE ei.id = email_attachments.email_ingestion_id
        AND ei.org_id = public.current_user_org_id()
        AND (
          public.current_user_role() = 'admin'
          OR public.can_access_location(ei.location_id)
        )
    )
  );

CREATE POLICY email_attachments_insert_scoped
  ON public.email_attachments FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.email_ingestions ei
      WHERE ei.id = email_attachments.email_ingestion_id
        AND ei.org_id = public.current_user_org_id()
        AND (
          public.current_user_role() = 'admin'
          OR public.can_access_location(ei.location_id)
        )
    )
  );

CREATE POLICY email_attachments_update_scoped
  ON public.email_attachments FOR UPDATE
  USING (
    EXISTS (
      SELECT 1
      FROM public.email_ingestions ei
      WHERE ei.id = email_attachments.email_ingestion_id
        AND ei.org_id = public.current_user_org_id()
        AND (
          public.current_user_role() = 'admin'
          OR public.can_access_location(ei.location_id)
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.email_ingestions ei
      WHERE ei.id = email_attachments.email_ingestion_id
        AND ei.org_id = public.current_user_org_id()
        AND (
          public.current_user_role() = 'admin'
          OR public.can_access_location(ei.location_id)
        )
    )
  );

CREATE POLICY email_attachments_delete_scoped
  ON public.email_attachments FOR DELETE
  USING (
    EXISTS (
      SELECT 1
      FROM public.email_ingestions ei
      WHERE ei.id = email_attachments.email_ingestion_id
        AND ei.org_id = public.current_user_org_id()
        AND (
          public.current_user_role() = 'admin'
          OR public.can_access_location(ei.location_id)
        )
    )
  );

COMMIT;
