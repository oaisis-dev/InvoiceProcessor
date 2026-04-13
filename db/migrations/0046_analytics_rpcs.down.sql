BEGIN;

DROP FUNCTION IF EXISTS public.get_spend_by_period(TEXT, DATE, DATE);
DROP FUNCTION IF EXISTS public.get_spend_by_vendor(DATE, DATE, INT);
DROP FUNCTION IF EXISTS public.get_processing_metrics_by_period(TEXT, DATE, DATE);

COMMIT;
