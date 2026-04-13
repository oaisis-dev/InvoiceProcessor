BEGIN;

-- ---------------------------------------------------------------------------
-- 1) Keep exactly one default location per organization when locations change
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.locations_before_write_default_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.is_default IS DISTINCT FROM TRUE AND NOT EXISTS (
      SELECT 1
      FROM public.locations existing
      WHERE existing.org_id = NEW.org_id
    ) THEN
      NEW.is_default := TRUE;
    END IF;
  END IF;

  IF NEW.is_default = TRUE THEN
    UPDATE public.locations
    SET is_default = FALSE
    WHERE org_id = NEW.org_id
      AND id IS DISTINCT FROM NEW.id
      AND is_default = TRUE;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.locations_after_write_default_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_org_id UUID;
BEGIN
  v_org_id := COALESCE(NEW.org_id, OLD.org_id);

  IF v_org_id IS NULL THEN
    RETURN NULL;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.locations existing
    WHERE existing.org_id = v_org_id
  )
  AND NOT EXISTS (
    SELECT 1
    FROM public.locations existing
    WHERE existing.org_id = v_org_id
      AND existing.is_default = TRUE
  ) THEN
    UPDATE public.locations
    SET is_default = TRUE
    WHERE id = (
      SELECT replacement.id
      FROM public.locations replacement
      WHERE replacement.org_id = v_org_id
      ORDER BY replacement.created_at ASC, replacement.id ASC
      LIMIT 1
    );
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_locations_default_flag_before_insert ON public.locations;
DROP TRIGGER IF EXISTS trg_locations_default_guard_before_write ON public.locations;
DROP TRIGGER IF EXISTS trg_locations_default_guard_after_write ON public.locations;

CREATE TRIGGER trg_locations_default_guard_before_write
BEFORE INSERT OR UPDATE OF is_default, org_id ON public.locations
FOR EACH ROW
EXECUTE FUNCTION public.locations_before_write_default_guard();

CREATE TRIGGER trg_locations_default_guard_after_write
AFTER UPDATE OF is_default, org_id OR DELETE ON public.locations
FOR EACH ROW
EXECUTE FUNCTION public.locations_after_write_default_guard();

-- ---------------------------------------------------------------------------
-- 2) Keep the default location inbox mirror aligned with active accounts
-- ---------------------------------------------------------------------------

UPDATE public.locations AS l
SET intake_email = active_account.email_address
FROM (
  SELECT DISTINCT ON (ea.org_id)
    ea.org_id,
    ea.email_address
  FROM public.email_accounts ea
  WHERE ea.is_active = TRUE
  ORDER BY ea.org_id, ea.updated_at DESC, ea.created_at DESC, ea.id DESC
) AS active_account
WHERE l.org_id = active_account.org_id
  AND l.is_default = TRUE;

UPDATE public.locations AS l
SET intake_email = NULL
WHERE l.is_default = TRUE
  AND NOT EXISTS (
    SELECT 1
    FROM public.email_accounts ea
    WHERE ea.org_id = l.org_id
      AND ea.is_active = TRUE
  );

COMMIT;
