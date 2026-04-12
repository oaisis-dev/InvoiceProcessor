BEGIN;

ALTER TABLE public.email_ingestions
  DROP COLUMN IF EXISTS marked_read_at,
  DROP COLUMN IF EXISTS mark_read_error,
  DROP COLUMN IF EXISTS mark_read_status;

COMMIT;
