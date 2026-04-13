BEGIN;

ALTER TABLE public.email_ingestions
  ADD COLUMN IF NOT EXISTS mark_read_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (mark_read_status IN ('pending', 'completed', 'failed')),
  ADD COLUMN IF NOT EXISTS mark_read_error TEXT,
  ADD COLUMN IF NOT EXISTS marked_read_at TIMESTAMPTZ;

UPDATE public.email_ingestions
SET
  mark_read_status = CASE
    WHEN status = 'completed' THEN 'completed'
    WHEN status = 'failed' THEN 'failed'
    ELSE 'pending'
  END,
  mark_read_error = CASE
    WHEN status = 'failed' THEN COALESCE(error_message, mark_read_error)
    ELSE NULL
  END,
  marked_read_at = CASE
    WHEN status = 'completed' THEN COALESCE(processed_at, updated_at, created_at, NOW())
    ELSE NULL
  END;

COMMIT;
