BEGIN;

-- Atomically provisions a new account: organization + default location + admin user.
-- Called from the Clerk user.created webhook and the JIT fallback endpoint.
CREATE OR REPLACE FUNCTION public.provision_new_account(
  p_email TEXT,
  p_display_name TEXT,
  p_clerk_user_id TEXT,
  p_identity_column TEXT  -- 'clerk_dev_id' or 'clerk_prod_id'
)
RETURNS TABLE(org_id UUID, location_id UUID, user_id UUID)
LANGUAGE plpgsql
AS $$
DECLARE
  v_org_id UUID;
  v_location_id UUID;
  v_user_id UUID;
  v_org_name TEXT;
  v_slug TEXT;
  v_domain TEXT;
BEGIN
  -- Derive org name from email domain
  v_domain := split_part(p_email, '@', 2);
  v_org_name := initcap(split_part(v_domain, '.', 1));
  v_slug := lower(split_part(v_domain, '.', 1)) || '-' || substr(gen_random_uuid()::text, 1, 8);

  INSERT INTO public.organizations (name, slug)
  VALUES (v_org_name, v_slug)
  RETURNING id INTO v_org_id;

  INSERT INTO public.locations (org_id, name)
  VALUES (v_org_id, 'Main')
  RETURNING id INTO v_location_id;

  -- Always set external_id (NOT NULL column) regardless of environment.
  IF p_identity_column = 'clerk_prod_id' THEN
    INSERT INTO public.users (org_id, location_id, email, display_name, role, external_id, clerk_prod_id)
    VALUES (v_org_id, v_location_id, p_email, p_display_name, 'admin', p_clerk_user_id, p_clerk_user_id)
    RETURNING id INTO v_user_id;
  ELSE
    INSERT INTO public.users (org_id, location_id, email, display_name, role, external_id, clerk_dev_id)
    VALUES (v_org_id, v_location_id, p_email, p_display_name, 'admin', p_clerk_user_id, p_clerk_user_id)
    RETURNING id INTO v_user_id;
  END IF;

  RETURN QUERY SELECT v_org_id, v_location_id, v_user_id;
END;
$$;

COMMIT;
