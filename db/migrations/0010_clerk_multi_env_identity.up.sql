BEGIN;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS clerk_dev_id TEXT,
  ADD COLUMN IF NOT EXISTS clerk_prod_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_clerk_dev_id_unique
  ON public.users (clerk_dev_id)
  WHERE clerk_dev_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_clerk_prod_id_unique
  ON public.users (clerk_prod_id)
  WHERE clerk_prod_id IS NOT NULL;

-- Backfill legacy single-id setups into dev mapping by default.
UPDATE public.users
SET clerk_dev_id = external_id
WHERE clerk_dev_id IS NULL
  AND external_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    (
      SELECT u.role
      FROM public.users u
      WHERE (
        u.external_id = public.current_user_external_id()
        OR u.clerk_dev_id = public.current_user_external_id()
        OR u.clerk_prod_id = public.current_user_external_id()
      )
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
    WHERE (
      u.external_id = public.current_user_external_id()
      OR u.clerk_dev_id = public.current_user_external_id()
      OR u.clerk_prod_id = public.current_user_external_id()
    )
      AND u.is_active = TRUE
    LIMIT 1
  );
$$;

COMMIT;
