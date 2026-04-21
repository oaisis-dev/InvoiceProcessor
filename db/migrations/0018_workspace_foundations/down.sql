BEGIN;

DROP INDEX IF EXISTS public.idx_email_accounts_one_active_per_org;

ALTER TABLE public.email_accounts
  DROP CONSTRAINT IF EXISTS email_accounts_last_verification_status_check;

ALTER TABLE public.email_accounts
  DROP COLUMN IF EXISTS last_verified_at,
  DROP COLUMN IF EXISTS last_verification_status,
  DROP COLUMN IF EXISTS last_verification_error,
  DROP COLUMN IF EXISTS provider_account_id,
  DROP COLUMN IF EXISTS provider_metadata,
  DROP COLUMN IF EXISTS disconnected_at;

DROP POLICY IF EXISTS organization_invitations_delete_owner_only
  ON public.organization_invitations;
DROP POLICY IF EXISTS organization_invitations_update_owner_only
  ON public.organization_invitations;
DROP POLICY IF EXISTS organization_invitations_insert_owner_only
  ON public.organization_invitations;
DROP POLICY IF EXISTS organization_invitations_select_owner_only
  ON public.organization_invitations;

ALTER TABLE IF EXISTS public.organization_invitations DISABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS trg_organization_invitations_set_updated_at
  ON public.organization_invitations;

DROP TABLE IF EXISTS public.organization_invitations;

DROP INDEX IF EXISTS public.idx_locations_one_default_per_org;

DROP TRIGGER IF EXISTS trg_locations_default_flag_before_insert ON public.locations;
DROP FUNCTION IF EXISTS public.set_default_location_flag();

ALTER TABLE public.locations
  DROP COLUMN IF EXISTS is_default;

ALTER TABLE public.organizations
  DROP CONSTRAINT IF EXISTS organizations_workspace_type_check;

ALTER TABLE public.organizations
  DROP COLUMN IF EXISTS workspace_type;

COMMIT;
