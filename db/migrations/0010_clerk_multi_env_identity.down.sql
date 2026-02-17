BEGIN;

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

DROP INDEX IF EXISTS idx_users_clerk_prod_id_unique;
DROP INDEX IF EXISTS idx_users_clerk_dev_id_unique;

ALTER TABLE public.users
  DROP COLUMN IF EXISTS clerk_prod_id,
  DROP COLUMN IF EXISTS clerk_dev_id;

COMMIT;
