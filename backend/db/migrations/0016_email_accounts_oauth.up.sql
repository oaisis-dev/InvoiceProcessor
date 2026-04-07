BEGIN;

-- ---------------------------------------------------------------------------
-- 1) email_accounts — stores OAuth tokens for connected email inboxes
-- ---------------------------------------------------------------------------

CREATE TABLE public.email_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  location_id UUID REFERENCES public.locations(id) ON DELETE SET NULL,

  -- Provider info
  provider TEXT NOT NULL CHECK (provider IN ('google', 'microsoft')),
  email_address TEXT NOT NULL,

  -- OAuth tokens (AES-256-GCM encrypted at application level)
  access_token_encrypted TEXT NOT NULL,
  refresh_token_encrypted TEXT NOT NULL,
  token_expires_at TIMESTAMPTZ,

  -- Configuration
  subject_filter TEXT NOT NULL DEFAULT 'Invoice Upload',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,

  -- Status
  last_polled_at TIMESTAMPTZ,
  last_error TEXT,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- One email address per org (prevents double-connecting same inbox)
  UNIQUE (org_id, email_address)
);

CREATE INDEX idx_email_accounts_org_active
  ON public.email_accounts (org_id, is_active)
  WHERE is_active = TRUE;

CREATE INDEX idx_email_accounts_location
  ON public.email_accounts (location_id);

-- ---------------------------------------------------------------------------
-- 2) RLS — admin-only CRUD, org-scoped
-- ---------------------------------------------------------------------------

ALTER TABLE public.email_accounts ENABLE ROW LEVEL SECURITY;

CREATE POLICY email_accounts_select_scoped
  ON public.email_accounts FOR SELECT
  USING (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  );

CREATE POLICY email_accounts_insert_admin_only
  ON public.email_accounts FOR INSERT
  WITH CHECK (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  );

CREATE POLICY email_accounts_update_admin_only
  ON public.email_accounts FOR UPDATE
  USING (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  )
  WITH CHECK (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  );

CREATE POLICY email_accounts_delete_admin_only
  ON public.email_accounts FOR DELETE
  USING (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  );

COMMIT;
