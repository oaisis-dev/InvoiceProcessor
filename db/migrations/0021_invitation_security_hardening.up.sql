BEGIN;

ALTER TABLE public.organization_invitations
  ADD COLUMN IF NOT EXISTS token_encrypted TEXT;

-- Existing pending invites were distributed using the invitation UUID in the URL.
-- Re-hash those rows so the current links continue working until an owner refreshes them.
UPDATE public.organization_invitations
SET token_hash = encode(digest(id::text, 'sha256'), 'hex')
WHERE status = 'pending'
  AND token_encrypted IS NULL;

CREATE OR REPLACE FUNCTION public.claim_organization_invitation(
  p_invitation_id UUID,
  p_email TEXT,
  p_display_name TEXT,
  p_clerk_user_id TEXT,
  p_identity_column TEXT
)
RETURNS TABLE(
  invitation_id UUID,
  org_id UUID,
  role TEXT,
  member_id UUID
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_normalized_email TEXT := lower(trim(p_email));
  v_invitation public.organization_invitations%ROWTYPE;
  v_existing_identity public.users%ROWTYPE;
  v_existing_active_email public.users%ROWTYPE;
  v_inactive_membership public.users%ROWTYPE;
  v_default_location_id UUID;
  v_member_id UUID;
BEGIN
  IF p_identity_column NOT IN ('clerk_dev_id', 'clerk_prod_id') THEN
    RAISE EXCEPTION 'Unsupported identity column: %', p_identity_column;
  END IF;

  UPDATE public.organization_invitations AS invitations
  SET status = 'expired'
  WHERE invitations.status = 'pending'
    AND invitations.expires_at < now()
    AND lower(invitations.email) = v_normalized_email;

  SELECT *
  INTO v_invitation
  FROM public.organization_invitations AS invitations
  WHERE invitations.id = p_invitation_id
    AND lower(invitations.email) = v_normalized_email
    AND invitations.status = 'pending'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'That invitation is no longer available.';
  END IF;

  SELECT *
  INTO v_existing_identity
  FROM public.users AS users_table
  WHERE users_table.external_id = p_clerk_user_id
     OR users_table.clerk_dev_id = p_clerk_user_id
     OR users_table.clerk_prod_id = p_clerk_user_id
  ORDER BY users_table.is_active DESC, users_table.created_at ASC
  LIMIT 1
  FOR UPDATE;

  IF FOUND AND v_existing_identity.is_active THEN
    RAISE EXCEPTION 'This Clerk account is already provisioned for a workspace.';
  END IF;

  SELECT *
  INTO v_existing_active_email
  FROM public.users AS users_table
  WHERE lower(users_table.email) = v_normalized_email
    AND users_table.is_active = TRUE
  ORDER BY users_table.created_at ASC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    RAISE EXCEPTION 'This email address is already provisioned for another workspace.';
  END IF;

  SELECT locations.id
  INTO v_default_location_id
  FROM public.locations AS locations
  WHERE locations.org_id = v_invitation.org_id
    AND locations.is_default = TRUE
  LIMIT 1
  FOR UPDATE;

  IF v_default_location_id IS NULL THEN
    RAISE EXCEPTION 'The invited organization is missing a default location.';
  END IF;

  IF v_existing_identity.id IS NOT NULL THEN
    IF v_existing_identity.org_id <> v_invitation.org_id THEN
      RAISE EXCEPTION 'This Clerk account is already linked to another workspace.';
    END IF;

    UPDATE public.users AS users_table
    SET email = v_normalized_email,
        display_name = p_display_name,
        role = v_invitation.role,
        location_id = v_default_location_id,
        is_active = TRUE,
        external_id = p_clerk_user_id,
        clerk_dev_id = CASE
          WHEN p_identity_column = 'clerk_dev_id' THEN p_clerk_user_id
          ELSE users_table.clerk_dev_id
        END,
        clerk_prod_id = CASE
          WHEN p_identity_column = 'clerk_prod_id' THEN p_clerk_user_id
          ELSE users_table.clerk_prod_id
        END
    WHERE users_table.id = v_existing_identity.id
    RETURNING users_table.id INTO v_member_id;
  ELSE
    SELECT *
    INTO v_inactive_membership
    FROM public.users AS users_table
    WHERE users_table.org_id = v_invitation.org_id
      AND lower(users_table.email) = v_normalized_email
      AND users_table.is_active = FALSE
    ORDER BY users_table.updated_at DESC, users_table.created_at DESC
    LIMIT 1
    FOR UPDATE;

    IF FOUND THEN
      UPDATE public.users AS users_table
      SET email = v_normalized_email,
          display_name = p_display_name,
          role = v_invitation.role,
          location_id = v_default_location_id,
          is_active = TRUE,
          external_id = p_clerk_user_id,
          clerk_dev_id = CASE
            WHEN p_identity_column = 'clerk_dev_id' THEN p_clerk_user_id
            ELSE users_table.clerk_dev_id
          END,
          clerk_prod_id = CASE
            WHEN p_identity_column = 'clerk_prod_id' THEN p_clerk_user_id
            ELSE users_table.clerk_prod_id
          END
      WHERE users_table.id = v_inactive_membership.id
      RETURNING users_table.id INTO v_member_id;
    ELSE
      INSERT INTO public.users (
        org_id,
        location_id,
        email,
        display_name,
        role,
        is_active,
        external_id,
        clerk_dev_id,
        clerk_prod_id
      )
      VALUES (
        v_invitation.org_id,
        v_default_location_id,
        v_normalized_email,
        p_display_name,
        v_invitation.role,
        TRUE,
        p_clerk_user_id,
        CASE WHEN p_identity_column = 'clerk_dev_id' THEN p_clerk_user_id ELSE NULL END,
        CASE WHEN p_identity_column = 'clerk_prod_id' THEN p_clerk_user_id ELSE NULL END
      )
      RETURNING id INTO v_member_id;
    END IF;
  END IF;

  UPDATE public.organization_invitations AS invitations
  SET status = 'accepted',
      accepted_at = now(),
      revoked_at = NULL
  WHERE invitations.id = v_invitation.id;

  RETURN QUERY
  SELECT
    v_invitation.id,
    v_invitation.org_id,
    v_invitation.role,
    v_member_id;
END;
$$;

DO $$
BEGIN
  EXECUTE 'REVOKE ALL ON FUNCTION public.claim_organization_invitation(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC';

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.claim_organization_invitation(UUID, TEXT, TEXT, TEXT, TEXT) FROM anon';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.claim_organization_invitation(UUID, TEXT, TEXT, TEXT, TEXT) FROM authenticated';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.claim_organization_invitation(UUID, TEXT, TEXT, TEXT, TEXT) TO service_role';
  END IF;
END;
$$;

COMMIT;
