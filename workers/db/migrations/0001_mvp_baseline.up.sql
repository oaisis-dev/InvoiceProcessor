BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

CREATE TABLE IF NOT EXISTS organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    logo_url TEXT,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS locations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    address TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    location_id UUID REFERENCES locations (id) ON DELETE SET NULL,
    external_id TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL,
    display_name TEXT,
    role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'manager', 'staff')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    location_id UUID REFERENCES locations (id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'uploaded' CHECK (status IN ('uploaded', 'queued', 'processing', 'ready_for_review', 'failed', 'cancelled', 'approved', 'exported')),
    processing_stage TEXT CHECK (processing_stage IS NULL OR processing_stage IN ('ocr', 'extraction', 'validation', 'classification')),
    source TEXT NOT NULL DEFAULT 'web_upload' CHECK (source IN ('web_upload', 'email')),
    vendor_name TEXT,
    invoice_number TEXT,
    invoice_date DATE,
    total_amount NUMERIC(12, 2),
    original_filename TEXT NOT NULL,
    stored_path TEXT NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    raw_text TEXT,
    confidence_scores JSONB,
    error_message TEXT,
    uploaded_by UUID REFERENCES users (id) ON DELETE SET NULL,
    approved_by UUID REFERENCES users (id) ON DELETE SET NULL,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed_at TIMESTAMPTZ,
    approved_at TIMESTAMPTZ,
    exported_at TIMESTAMPTZ,
    rejection_note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS invoice_line_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id UUID NOT NULL REFERENCES invoices (id) ON DELETE CASCADE,
    sort_order SMALLINT NOT NULL,
    quantity NUMERIC(10, 3),
    size TEXT,
    unit TEXT,
    description TEXT,
    item_code TEXT,
    unit_price NUMERIC(12, 4),
    extended_price NUMERIC(12, 2),
    category TEXT,
    account INTEGER,
    sub_account INTEGER,
    extra JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vendor_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    vendor_name TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    field_mappings JSONB NOT NULL DEFAULT '{}'::jsonb,
    category_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
    approved_emails TEXT[] NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS processing_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id UUID NOT NULL REFERENCES invoices (id) ON DELETE CASCADE,
    attempt SMALLINT NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed')),
    stage TEXT CHECK (stage IS NULL OR stage IN ('ocr', 'extraction', 'validation', 'classification', 'export')),
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    error_message TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    user_id UUID REFERENCES users (id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id UUID,
    changes JSONB,
    ip_address INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_locations_org_id ON locations (org_id);
CREATE INDEX IF NOT EXISTS idx_users_org_id ON users (org_id);
CREATE INDEX IF NOT EXISTS idx_users_external_id ON users (external_id);
CREATE INDEX IF NOT EXISTS idx_invoices_org_id ON invoices (org_id);
CREATE INDEX IF NOT EXISTS idx_invoices_org_status ON invoices (org_id, status);
CREATE INDEX IF NOT EXISTS idx_invoices_org_vendor_name ON invoices (org_id, vendor_name);
CREATE INDEX IF NOT EXISTS idx_invoices_org_invoice_date_desc ON invoices (org_id, invoice_date DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_org_invoice_number ON invoices (org_id, invoice_number);
CREATE INDEX IF NOT EXISTS idx_invoice_line_items_invoice_id ON invoice_line_items (invoice_id);
CREATE INDEX IF NOT EXISTS idx_invoice_line_items_category ON invoice_line_items (category);
CREATE UNIQUE INDEX IF NOT EXISTS idx_vendor_rules_org_vendor_name_unique ON vendor_rules (org_id, LOWER(vendor_name));
CREATE INDEX IF NOT EXISTS idx_processing_jobs_invoice_id ON processing_jobs (invoice_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_org_created_at_desc ON audit_logs (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_resource ON audit_logs (resource_type, resource_id);

CREATE TRIGGER trg_organizations_set_updated_at
BEFORE UPDATE ON organizations
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_locations_set_updated_at
BEFORE UPDATE ON locations
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_users_set_updated_at
BEFORE UPDATE ON users
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_invoices_set_updated_at
BEFORE UPDATE ON invoices
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_invoice_line_items_set_updated_at
BEFORE UPDATE ON invoice_line_items
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_vendor_rules_set_updated_at
BEFORE UPDATE ON vendor_rules
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

CREATE OR REPLACE FUNCTION current_user_org_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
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
$$;

ALTER TABLE locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE vendor_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE processing_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_line_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY locations_select_org_scope ON locations
FOR SELECT
USING (org_id = current_user_org_id());

CREATE POLICY locations_write_org_scope ON locations
FOR ALL
USING (org_id = current_user_org_id())
WITH CHECK (org_id = current_user_org_id());

CREATE POLICY users_select_org_scope ON users
FOR SELECT
USING (org_id = current_user_org_id());

CREATE POLICY users_write_org_scope ON users
FOR ALL
USING (org_id = current_user_org_id())
WITH CHECK (org_id = current_user_org_id());

CREATE POLICY invoices_select_org_scope ON invoices
FOR SELECT
USING (org_id = current_user_org_id());

CREATE POLICY invoices_write_org_scope ON invoices
FOR ALL
USING (org_id = current_user_org_id())
WITH CHECK (org_id = current_user_org_id());

CREATE POLICY vendor_rules_select_org_scope ON vendor_rules
FOR SELECT
USING (org_id = current_user_org_id());

CREATE POLICY vendor_rules_write_org_scope ON vendor_rules
FOR ALL
USING (org_id = current_user_org_id())
WITH CHECK (org_id = current_user_org_id());

CREATE POLICY audit_logs_select_org_scope ON audit_logs
FOR SELECT
USING (org_id = current_user_org_id());

CREATE POLICY audit_logs_write_org_scope ON audit_logs
FOR ALL
USING (org_id = current_user_org_id())
WITH CHECK (org_id = current_user_org_id());

CREATE POLICY processing_jobs_select_org_scope ON processing_jobs
FOR SELECT
USING (
    EXISTS (
        SELECT 1
        FROM invoices i
        WHERE i.id = processing_jobs.invoice_id
          AND i.org_id = current_user_org_id()
    )
);

CREATE POLICY processing_jobs_write_org_scope ON processing_jobs
FOR ALL
USING (
    EXISTS (
        SELECT 1
        FROM invoices i
        WHERE i.id = processing_jobs.invoice_id
          AND i.org_id = current_user_org_id()
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM invoices i
        WHERE i.id = processing_jobs.invoice_id
          AND i.org_id = current_user_org_id()
    )
);

CREATE POLICY invoice_line_items_select_org_scope ON invoice_line_items
FOR SELECT
USING (
    EXISTS (
        SELECT 1
        FROM invoices i
        WHERE i.id = invoice_line_items.invoice_id
          AND i.org_id = current_user_org_id()
    )
);

CREATE POLICY invoice_line_items_write_org_scope ON invoice_line_items
FOR ALL
USING (
    EXISTS (
        SELECT 1
        FROM invoices i
        WHERE i.id = invoice_line_items.invoice_id
          AND i.org_id = current_user_org_id()
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM invoices i
        WHERE i.id = invoice_line_items.invoice_id
          AND i.org_id = current_user_org_id()
    )
);

COMMIT;
