-- Retire the redundant `amount` line-item canonical field.
--
-- `system_canonical_fields` seeded both `amount` and `extended_price` as
-- numeric line-item fields. Semantically identical — the line's total
-- (quantity × unit_price). Gemini reliably picked `amount` when both were
-- in the dynamic response schema, leaving `extended_price` null. But the
-- DB column is `invoice_line_items.extended_price`; `amount` only survived
-- in `normalized_document.line_items[].amount` via `extra='allow'` and
-- never reached a real column, so persisted line items always showed
-- `extended_price = NULL` for invoices where the LLM chose `amount`.
--
-- Flipping `is_active = false` stops the field from appearing in the spec
-- list the worker sends to OCR. The LLM then has only `extended_price` to
-- populate. No data migration needed — existing invoices' normalized_document
-- blobs already carry the historical value under whichever key the LLM
-- picked at extraction time (worker-side coalesce in SmartExtractStep
-- handles new-shape persistence for anything still slipping through).

UPDATE public.system_canonical_fields
SET is_active = false,
    updated_at = now()
WHERE section_type = 'line_item'
  AND field_key = 'amount';
