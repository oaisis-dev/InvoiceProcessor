BEGIN;

DROP TRIGGER IF EXISTS trg_locations_default_guard_after_write ON public.locations;
DROP TRIGGER IF EXISTS trg_locations_default_guard_before_write ON public.locations;

CREATE TRIGGER trg_locations_default_flag_before_insert
BEFORE INSERT ON public.locations
FOR EACH ROW
EXECUTE FUNCTION public.set_default_location_flag();

DROP FUNCTION IF EXISTS public.locations_after_write_default_guard();
DROP FUNCTION IF EXISTS public.locations_before_write_default_guard();

COMMIT;
