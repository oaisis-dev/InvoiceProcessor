-- 0013_add_line_item_tax_amount.up.sql
-- Add per-line-item tax_amount to invoice_line_items.
-- Invoices like Rentokil show per-service tax rows (e.g. "TX SALES TAX 6.73")
-- that were previously skipped, causing total mismatches.

ALTER TABLE public.invoice_line_items
  ADD COLUMN tax_amount NUMERIC(12, 2);

-- Recreate upsert_line_items RPC to include tax_amount
CREATE OR REPLACE FUNCTION upsert_line_items(
    p_invoice_id UUID,
    p_items JSONB
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_count INTEGER := 0;
BEGIN
    DELETE FROM invoice_line_items WHERE invoice_id = p_invoice_id;

    INSERT INTO invoice_line_items (
        invoice_id, sort_order, quantity, size, unit,
        description, item_code, unit_price, extended_price,
        tax_amount, category, account, sub_account, extra
    )
    SELECT
        p_invoice_id,
        (item->>'sort_order')::SMALLINT,
        NULLIF(item->>'quantity', '')::NUMERIC(10,3),
        item->>'size',
        item->>'unit',
        item->>'description',
        item->>'item_code',
        NULLIF(item->>'unit_price', '')::NUMERIC(12,4),
        NULLIF(item->>'extended_price', '')::NUMERIC(12,2),
        NULLIF(item->>'tax_amount', '')::NUMERIC(12,2),
        item->>'category',
        NULLIF(item->>'account', '')::INTEGER,
        NULLIF(item->>'sub_account', '')::INTEGER,
        COALESCE(NULLIF(item -> 'extra', 'null'::jsonb), '{}'::jsonb)
    FROM jsonb_array_elements(p_items) AS item;

    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;
