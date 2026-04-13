-- 0012_add_has_total_mismatch.up.sql
-- Add has_total_mismatch flag to invoices.
-- Set by the validate pipeline step when line item extended_prices
-- do not sum to the invoice total_amount.

ALTER TABLE public.invoices
  ADD COLUMN has_total_mismatch boolean NOT NULL DEFAULT false;
