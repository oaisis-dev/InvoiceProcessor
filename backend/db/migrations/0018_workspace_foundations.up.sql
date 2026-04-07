BEGIN;

-- ---------------------------------------------------------------------------
-- 1) Workspace type and explicit default locations
-- ---------------------------------------------------------------------------

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS workspace_type TEXT NOT NULL DEFAULT 'organization';

ALTER TABLE public.organizations
  DROP CONSTRAINT IF EXISTS organizations_workspace_type_check;

ALTER TABLE public.organizations
  ADD CONSTRAINT organizations_workspace_type_check
  CHECK (workspace_type IN ('individual', 'organization'));

ALTER TABLE public.locations
  ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE;

CREATE OR REPLACE FUNCTION public.set_default_location_flag()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.is_default = TRUE THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.locations existing
    WHERE existing.org_id = NEW.org_id
  ) THEN
    NEW.is_default := TRUE;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_locations_default_flag_before_insert ON public.locations;

CREATE TRIGGER trg_locations_default_flag_before_insert
BEFORE INSERT ON public.locations
FOR EACH ROW
EXECUTE FUNCTION public.set_default_location_flag();

WITH ranked_locations AS (
  SELECT
    l.id,
    l.org_id,
    ROW_NUMBER() OVER (
      PARTITION BY l.org_id
      ORDER BY l.created_at ASC, l.id ASC
    ) AS row_num
  FROM public.locations l
)
UPDATE public.locations AS l
SET is_default = TRUE
FROM ranked_locations AS ranked
WHERE l.id = ranked.id
  AND ranked.row_num = 1
  AND NOT EXISTS (
    SELECT 1
    FROM public.locations existing
    WHERE existing.org_id = ranked.org_id
      AND existing.is_default = TRUE
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_locations_one_default_per_org
  ON public.locations (org_id)
  WHERE is_default = TRUE;

-- ---------------------------------------------------------------------------
-- 2) Invitation foundation
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.organization_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'manager')),
  invited_by_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_org_invitations_org_status
  ON public.organization_invitations (org_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_org_invitations_email
  ON public.organization_invitations (LOWER(email));

CREATE UNIQUE INDEX IF NOT EXISTS idx_org_invitations_org_email_pending_unique
  ON public.organization_invitations (org_id, LOWER(email))
  WHERE status = 'pending';

DROP TRIGGER IF EXISTS trg_organization_invitations_set_updated_at
  ON public.organization_invitations;

CREATE TRIGGER trg_organization_invitations_set_updated_at
BEFORE UPDATE ON public.organization_invitations
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.organization_invitations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS organization_invitations_select_owner_only
  ON public.organization_invitations;
DROP POLICY IF EXISTS organization_invitations_insert_owner_only
  ON public.organization_invitations;
DROP POLICY IF EXISTS organization_invitations_update_owner_only
  ON public.organization_invitations;
DROP POLICY IF EXISTS organization_invitations_delete_owner_only
  ON public.organization_invitations;

CREATE POLICY organization_invitations_select_owner_only
  ON public.organization_invitations FOR SELECT
  USING (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  );

CREATE POLICY organization_invitations_insert_owner_only
  ON public.organization_invitations FOR INSERT
  WITH CHECK (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  );

CREATE POLICY organization_invitations_update_owner_only
  ON public.organization_invitations FOR UPDATE
  USING (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  )
  WITH CHECK (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  );

CREATE POLICY organization_invitations_delete_owner_only
  ON public.organization_invitations FOR DELETE
  USING (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  );

-- ---------------------------------------------------------------------------
-- 3) Single active inbox and verification metadata
-- ---------------------------------------------------------------------------

ALTER TABLE public.email_accounts
  ADD COLUMN IF NOT EXISTS last_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_verification_status TEXT NOT NULL DEFAULT 'unverified',
  ADD COLUMN IF NOT EXISTS last_verification_error TEXT,
  ADD COLUMN IF NOT EXISTS provider_account_id TEXT,
  ADD COLUMN IF NOT EXISTS provider_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS disconnected_at TIMESTAMPTZ;

ALTER TABLE public.email_accounts
  DROP CONSTRAINT IF EXISTS email_accounts_last_verification_status_check;

ALTER TABLE public.email_accounts
  ADD CONSTRAINT email_accounts_last_verification_status_check
  CHECK (last_verification_status IN ('unverified', 'verified', 'failed'));

UPDATE public.email_accounts AS ea
SET location_id = l.id
FROM public.locations AS l
WHERE ea.location_id IS NULL
  AND l.org_id = ea.org_id
  AND l.is_default = TRUE;

WITH ranked_active_accounts AS (
  SELECT
    ea.id,
    ROW_NUMBER() OVER (
      PARTITION BY ea.org_id
      ORDER BY ea.updated_at DESC, ea.created_at DESC, ea.id DESC
    ) AS row_num
  FROM public.email_accounts ea
  WHERE ea.is_active = TRUE
)
UPDATE public.email_accounts AS ea
SET is_active = FALSE,
    disconnected_at = COALESCE(ea.disconnected_at, now()),
    last_error = COALESCE(
      ea.last_error,
      'Deactivated during single-inbox migration.'
    )
FROM ranked_active_accounts AS ranked
WHERE ea.id = ranked.id
  AND ranked.row_num > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_email_accounts_one_active_per_org
  ON public.email_accounts (org_id)
  WHERE is_active = TRUE;

UPDATE public.locations AS l
SET intake_email = ea.email_address
FROM public.email_accounts AS ea
WHERE ea.location_id = l.id
  AND ea.is_active = TRUE;

COMMIT;
