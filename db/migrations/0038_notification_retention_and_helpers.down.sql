BEGIN;

DROP FUNCTION IF EXISTS public.increment_delivery_retry_count(UUID);
DROP FUNCTION IF EXISTS public.cleanup_old_notifications(INTEGER, INTEGER);

COMMIT;
