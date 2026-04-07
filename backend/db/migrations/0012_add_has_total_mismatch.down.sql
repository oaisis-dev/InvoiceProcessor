-- 0012_add_has_total_mismatch.down.sql

ALTER TABLE public.invoices
  DROP COLUMN IF EXISTS has_total_mismatch;
