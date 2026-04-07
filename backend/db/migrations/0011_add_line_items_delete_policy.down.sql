-- 0011_add_line_items_delete_policy.down.sql

DROP POLICY IF EXISTS "Users can delete line items for their org invoices"
  ON public.invoice_line_items;