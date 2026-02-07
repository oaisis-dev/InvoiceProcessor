-- Baseline schema snapshot from Supabase (via MCP) on 2026-02-07
-- Source migration: 20260206142039_mvp_schema_baseline

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS public.organizations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    slug text NOT NULL,
    logo_url text,
    settings jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT organizations_slug_key UNIQUE (slug)
);

CREATE TABLE IF NOT EXISTS public.locations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    name text NOT NULL,
    address text,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    location_id uuid REFERENCES public.locations(id) ON DELETE SET NULL,
    external_id text NOT NULL,
    email text NOT NULL,
    display_name text,
    role text NOT NULL DEFAULT 'staff'::text,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT users_external_id_key UNIQUE (external_id),
    CONSTRAINT users_role_check CHECK ((role = ANY (ARRAY['admin'::text, 'manager'::text, 'staff'::text])))
);

CREATE TABLE IF NOT EXISTS public.invoices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    location_id uuid REFERENCES public.locations(id) ON DELETE SET NULL,
    status text NOT NULL DEFAULT 'uploaded'::text,
    processing_stage text,
    source text NOT NULL DEFAULT 'web_upload'::text,
    vendor_name text,
    invoice_number text,
    invoice_date date,
    total_amount numeric,
    original_filename text NOT NULL,
    stored_path text NOT NULL,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    raw_text text,
    confidence_scores jsonb,
    error_message text,
    uploaded_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
    approved_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
    uploaded_at timestamptz NOT NULL DEFAULT now(),
    processed_at timestamptz,
    approved_at timestamptz,
    exported_at timestamptz,
    rejection_note text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT invoices_status_check CHECK ((status = ANY (ARRAY['uploaded'::text, 'queued'::text, 'processing'::text, 'ready_for_review'::text, 'failed'::text, 'cancelled'::text, 'approved'::text, 'exported'::text]))),
    CONSTRAINT invoices_processing_stage_check CHECK (((processing_stage IS NULL) OR (processing_stage = ANY (ARRAY['ocr'::text, 'extraction'::text, 'validation'::text, 'classification'::text])))),
    CONSTRAINT invoices_source_check CHECK ((source = ANY (ARRAY['web_upload'::text, 'email'::text])))
);

CREATE TABLE IF NOT EXISTS public.invoice_line_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
    sort_order smallint NOT NULL,
    quantity numeric,
    size text,
    unit text,
    description text,
    item_code text,
    unit_price numeric,
    extended_price numeric,
    category text,
    account integer,
    sub_account integer,
    extra jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.vendor_rules (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    vendor_name text NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    field_mappings jsonb NOT NULL DEFAULT '{}'::jsonb,
    category_overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
    approved_emails text[] NOT NULL DEFAULT '{}'::text[],
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.processing_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
    attempt smallint NOT NULL DEFAULT 1,
    status text NOT NULL DEFAULT 'pending'::text,
    stage text,
    started_at timestamptz,
    completed_at timestamptz,
    error_message text,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT processing_jobs_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'running'::text, 'completed'::text, 'failed'::text]))),
    CONSTRAINT processing_jobs_stage_check CHECK (((stage IS NULL) OR (stage = ANY (ARRAY['ocr'::text, 'extraction'::text, 'validation'::text, 'classification'::text, 'export'::text]))))
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
    action text NOT NULL,
    resource_type text NOT NULL,
    resource_id uuid,
    changes jsonb,
    ip_address inet,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.current_user_org_id()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
    WITH auth_context AS (
        SELECT NULLIF(current_setting('request.jwt.claim.sub', TRUE), '') AS subject
    )
    SELECT u.org_id
    FROM public.users u
    CROSS JOIN auth_context ctx
    WHERE u.is_active = TRUE
      AND ctx.subject IS NOT NULL
      AND (u.id::TEXT = ctx.subject OR u.external_id = ctx.subject)
    ORDER BY u.created_at ASC
    LIMIT 1;
$function$;

CREATE INDEX IF NOT EXISTS idx_locations_org_id ON public.locations USING btree (org_id);

CREATE INDEX IF NOT EXISTS idx_users_org_id ON public.users USING btree (org_id);
CREATE INDEX IF NOT EXISTS idx_users_external_id ON public.users USING btree (external_id);

CREATE INDEX IF NOT EXISTS idx_invoices_org_id ON public.invoices USING btree (org_id);
CREATE INDEX IF NOT EXISTS idx_invoices_org_status ON public.invoices USING btree (org_id, status);
CREATE INDEX IF NOT EXISTS idx_invoices_org_vendor_name ON public.invoices USING btree (org_id, vendor_name);
CREATE INDEX IF NOT EXISTS idx_invoices_org_invoice_date_desc ON public.invoices USING btree (org_id, invoice_date DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_org_invoice_number ON public.invoices USING btree (org_id, invoice_number);

CREATE INDEX IF NOT EXISTS idx_invoice_line_items_invoice_id ON public.invoice_line_items USING btree (invoice_id);
CREATE INDEX IF NOT EXISTS idx_invoice_line_items_category ON public.invoice_line_items USING btree (category);

CREATE UNIQUE INDEX IF NOT EXISTS idx_vendor_rules_org_vendor_name_unique
    ON public.vendor_rules USING btree (org_id, lower(vendor_name));

CREATE INDEX IF NOT EXISTS idx_processing_jobs_invoice_id ON public.processing_jobs USING btree (invoice_id);

CREATE INDEX IF NOT EXISTS idx_audit_logs_org_created_at_desc
    ON public.audit_logs USING btree (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_resource
    ON public.audit_logs USING btree (resource_type, resource_id);

ALTER TABLE public.locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_line_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.processing_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY locations_select_org_scope
    ON public.locations
    FOR SELECT
    TO public
    USING (org_id = current_user_org_id());

CREATE POLICY locations_write_org_scope
    ON public.locations
    FOR ALL
    TO public
    USING (org_id = current_user_org_id())
    WITH CHECK (org_id = current_user_org_id());

CREATE POLICY users_select_org_scope
    ON public.users
    FOR SELECT
    TO public
    USING (org_id = current_user_org_id());

CREATE POLICY users_write_org_scope
    ON public.users
    FOR ALL
    TO public
    USING (org_id = current_user_org_id())
    WITH CHECK (org_id = current_user_org_id());

CREATE POLICY invoices_select_org_scope
    ON public.invoices
    FOR SELECT
    TO public
    USING (org_id = current_user_org_id());

CREATE POLICY invoices_write_org_scope
    ON public.invoices
    FOR ALL
    TO public
    USING (org_id = current_user_org_id())
    WITH CHECK (org_id = current_user_org_id());

CREATE POLICY invoice_line_items_select_org_scope
    ON public.invoice_line_items
    FOR SELECT
    TO public
    USING (
        EXISTS (
            SELECT 1
            FROM public.invoices i
            WHERE i.id = invoice_line_items.invoice_id
              AND i.org_id = current_user_org_id()
        )
    );

CREATE POLICY invoice_line_items_write_org_scope
    ON public.invoice_line_items
    FOR ALL
    TO public
    USING (
        EXISTS (
            SELECT 1
            FROM public.invoices i
            WHERE i.id = invoice_line_items.invoice_id
              AND i.org_id = current_user_org_id()
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1
            FROM public.invoices i
            WHERE i.id = invoice_line_items.invoice_id
              AND i.org_id = current_user_org_id()
        )
    );

CREATE POLICY vendor_rules_select_org_scope
    ON public.vendor_rules
    FOR SELECT
    TO public
    USING (org_id = current_user_org_id());

CREATE POLICY vendor_rules_write_org_scope
    ON public.vendor_rules
    FOR ALL
    TO public
    USING (org_id = current_user_org_id())
    WITH CHECK (org_id = current_user_org_id());

CREATE POLICY processing_jobs_select_org_scope
    ON public.processing_jobs
    FOR SELECT
    TO public
    USING (
        EXISTS (
            SELECT 1
            FROM public.invoices i
            WHERE i.id = processing_jobs.invoice_id
              AND i.org_id = current_user_org_id()
        )
    );

CREATE POLICY processing_jobs_write_org_scope
    ON public.processing_jobs
    FOR ALL
    TO public
    USING (
        EXISTS (
            SELECT 1
            FROM public.invoices i
            WHERE i.id = processing_jobs.invoice_id
              AND i.org_id = current_user_org_id()
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1
            FROM public.invoices i
            WHERE i.id = processing_jobs.invoice_id
              AND i.org_id = current_user_org_id()
        )
    );

CREATE POLICY audit_logs_select_org_scope
    ON public.audit_logs
    FOR SELECT
    TO public
    USING (org_id = current_user_org_id());

CREATE POLICY audit_logs_write_org_scope
    ON public.audit_logs
    FOR ALL
    TO public
    USING (org_id = current_user_org_id())
    WITH CHECK (org_id = current_user_org_id());
