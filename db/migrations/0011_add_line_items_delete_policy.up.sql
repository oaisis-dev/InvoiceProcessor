-- 0011_add_line_items_delete_policy.up.sql
-- Add missing DELETE RLS policy for invoice_line_items.
-- Without this policy, the "delete-all then insert-all" save flow in the
-- invoice review page silently deletes zero rows, causing item duplication.

CREATE POLICY "Users can delete line items for their org invoices"
  ON public.invoice_line_items FOR DELETE
  USING (EXISTS (
    SELECT 1 FROM public.invoices
    WHERE invoices.id = invoice_line_items.invoice_id
      AND invoices.org_id = current_user_org_id()
  ));