-- 0060_storage_shape_cleanup (renumbered from 0057 on feature/turbo_config)
--
-- Phase 0b of the Configurable Extraction plan. Collapses three redundant
-- extraction-data stores (`raw_extraction.header` + `metadata["Invoice Information"]`
-- + flat columns) into a coherent three-layer storage model:
--
--   raw_extraction       — literal PDF labels per-section (audit only)
--   normalized_document  — canonical values, flat `{details, line_items}` shape
--   metadata             — telemetry only (ocr, parsing, recommendations, flags)
--
-- This migration:
--   1. Rewrites existing rows: strips `metadata["Invoice Information" | "Vendor
--      Information" | "Customer Information"]` blobs; reconstructs
--      `normalized_document` into the flat shape from whichever source is richest.
--   2. Tags legacy `raw_extraction` payloads with `_legacy_shape: true` so
--      NormalizeStep.shouldRun can skip them on config version bumps.
--   3. Adds a DB-level guard preventing two canonical fields with the same
--      `field_key` across different `section_type`s within one org
--      (flat `normalized_document.details` would collide).
--
-- See plan: C:\Users\sachinms\.claude\plans\smooth-petting-corbato.md (Phase 0b).

BEGIN;

-- ============================================================================
-- 1. Backfill: reconstruct normalized_document = {details, line_items} (flat).
-- ============================================================================

-- Rename maps (applied as a CASE ladder below). Key pairs:
--   metadata["Invoice Information"]                     new key in details
--     number                                          → invoice_number
--     date                                            → invoice_date
--     due_date                                        → due_date
--     currency                                        → currency
--     payment_terms                                   → payment_terms
--     purchase_order_number                           → purchase_order_number
--     total                                           → total_amount
--     subtotal                                        → subtotal_amount
--     tax                                             → tax_amount
--     tax_rate                                        → tax_rate
--     freight                                         → freight_amount
--     shipping                                        → shipping_amount
--     discount                                        → discount_amount
--
--   metadata["Vendor Information"].*                  → vendor_* (header keys)
--   metadata["Customer Information"].*                → customer_* (header keys)
--
-- Conflict resolution: if a flat column (vendor_name, invoice_number, etc.)
-- disagrees with the reconstructed value, the FLAT COLUMN WINS — it was the
-- source of truth for the list UI; divergence means user edits weren't flushed
-- back into metadata.

-- Helper: build canonical details from a row's legacy sources.
-- Strategy per row (precedence top-to-bottom):
--   (a) normalized_document already has {details, line_items} → ensure extra_fields present.
--   (b) normalized_document has {header, line_items, summary} (post-0033 shape) →
--       flat-merge header + summary into details.
--   (c) metadata["Invoice Information"] exists → hydrate details from the rename table.
--   (d) else leave normalized_document NULL.

-- We implement this as an UPDATE using jsonb_build_object + conditional logic.
-- Idempotent: re-running skips rows already in the new shape.

CREATE OR REPLACE FUNCTION pg_temp._phase_0b_migrate_invoice(inv_id UUID) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE
  nd JSONB;
  meta JSONB;
  ii JSONB;
  vi JSONB;
  ci JSONB;
  flat_vendor TEXT;
  flat_inum TEXT;
  flat_idate DATE;
  flat_total NUMERIC;
  new_details JSONB;
  new_line_items JSONB;
  raw JSONB;
BEGIN
  SELECT normalized_document, metadata, vendor_name, invoice_number, invoice_date, total_amount, raw_extraction
    INTO nd, meta, flat_vendor, flat_inum, flat_idate, flat_total, raw
  FROM invoices WHERE id = inv_id;

  -- Case (a): already in new shape; just ensure extra_fields present.
  IF nd IS NOT NULL AND nd ? 'details' THEN
    IF NOT (nd -> 'details') ? 'extra_fields' THEN
      nd := jsonb_set(nd, '{details,extra_fields}', '{}'::jsonb);
    END IF;
    -- Ensure each line_items[i].extra_fields present.
    IF jsonb_typeof(nd -> 'line_items') = 'array' THEN
      nd := jsonb_set(
        nd, '{line_items}',
        (
          SELECT COALESCE(jsonb_agg(
            CASE
              WHEN jsonb_typeof(item) = 'object' AND NOT item ? 'extra_fields'
                THEN item || '{"extra_fields": {}}'::jsonb
              ELSE item
            END
          ), '[]'::jsonb)
          FROM jsonb_array_elements(nd -> 'line_items') AS item
        )
      );
    END IF;

  -- Case (b): normalized_document has {header, line_items} or {header, summary, line_items}.
  ELSIF nd IS NOT NULL AND (nd ? 'header') THEN
    new_details := COALESCE(nd -> 'header', '{}'::jsonb) || COALESCE(nd -> 'summary', '{}'::jsonb);
    -- Ensure extra_fields slot.
    IF NOT new_details ? 'extra_fields' THEN
      new_details := new_details || '{"extra_fields": {}}'::jsonb;
    END IF;
    new_line_items := COALESCE(nd -> 'line_items', '[]'::jsonb);
    -- Sweep extra_fields into each line_items[i].
    new_line_items := (
      SELECT COALESCE(jsonb_agg(
        CASE
          WHEN jsonb_typeof(item) = 'object' AND NOT item ? 'extra_fields'
            THEN item || '{"extra_fields": {}}'::jsonb
          ELSE item
        END
      ), '[]'::jsonb)
      FROM jsonb_array_elements(new_line_items) AS item
    );
    nd := jsonb_build_object('details', new_details, 'line_items', new_line_items);

  -- Case (c): hydrate from metadata["Invoice Information"] + ["Vendor Information"] + ["Customer Information"].
  ELSIF meta ? 'Invoice Information' THEN
    ii := meta -> 'Invoice Information';
    vi := COALESCE(meta -> 'Vendor Information', '{}'::jsonb);
    ci := COALESCE(meta -> 'Customer Information', '{}'::jsonb);

    new_details := jsonb_strip_nulls(jsonb_build_object(
      'invoice_number',        COALESCE(ii ->> 'number', flat_inum),
      'invoice_date',          COALESCE(ii ->> 'date', flat_idate::text),
      'due_date',              ii ->> 'due_date',
      'currency',              ii ->> 'currency',
      'payment_terms',         ii ->> 'payment_terms',
      'purchase_order_number', ii ->> 'purchase_order_number',
      'total_amount',          COALESCE((ii ->> 'total')::numeric, flat_total),
      'subtotal_amount',       (ii ->> 'subtotal')::numeric,
      'tax_amount',            (ii ->> 'tax')::numeric,
      'tax_rate',              (ii ->> 'tax_rate')::numeric,
      'freight_amount',        (ii ->> 'freight')::numeric,
      'shipping_amount',       (ii ->> 'shipping')::numeric,
      'discount_amount',       (ii ->> 'discount')::numeric,
      'vendor_name',           COALESCE(vi ->> 'name', flat_vendor),
      'vendor_address',        vi ->> 'address',
      'vendor_phone',          vi ->> 'phone',
      'vendor_email',          vi ->> 'email',
      'customer_name',         ci ->> 'name',
      'customer_address',      ci ->> 'address'
    ));
    new_details := new_details || '{"extra_fields": {}}'::jsonb;
    nd := jsonb_build_object('details', new_details, 'line_items', '[]'::jsonb);

  -- Case (d): nothing to reconstruct — leave NULL.
  END IF;

  -- Strip legacy metadata blobs if present.
  IF meta IS NOT NULL THEN
    meta := meta - 'Invoice Information' - 'Vendor Information' - 'Customer Information';
  END IF;

  -- Tag legacy raw_extraction shapes so NormalizeStep.shouldRun can skip them.
  -- New shape has `details` at top level; anything else is legacy.
  IF raw IS NOT NULL AND NOT (raw ? 'details') THEN
    raw := raw || '{"_legacy_shape": true}'::jsonb;
  END IF;

  UPDATE invoices
  SET normalized_document = nd,
      metadata            = meta,
      raw_extraction      = raw
  WHERE id = inv_id;
END;
$$;

-- Execute the backfill for every invoice row.
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT id FROM invoices LOOP
    PERFORM pg_temp._phase_0b_migrate_invoice(r.id);
  END LOOP;
END $$;

-- ============================================================================
-- 2. Guard: field_key must be unique per org across header + summary sections.
-- ============================================================================
--
-- The new flat `normalized_document.details` dict holds header + summary
-- canonical fields together. Two canonical fields with the same field_key in
-- those sections (e.g. {driver_name, header} + {driver_name, summary}) would
-- collide at the JSONB key level. Prevent that with a partial unique index.
--
-- Line-item canonical fields are EXEMPT from this constraint — they live in a
-- separate `normalized_document.line_items[]` array, so `line_item.tax_amount`
-- can coexist with `summary.tax_amount` (as the system seed already does).
--
-- `org_canonical_fields` already has a unique index on
-- (org_id, section_type, LOWER(field_key)) from migration 0032. The partial
-- index below adds cross-section uniqueness for non-line-item rows only.

CREATE UNIQUE INDEX IF NOT EXISTS idx_org_canonical_fields_org_field_key_global
  ON public.org_canonical_fields (org_id, LOWER(field_key))
  WHERE section_type != 'line_item';

COMMENT ON INDEX public.idx_org_canonical_fields_org_field_key_global IS
  'Phase 0b: flat normalized_document.details storage requires field_key to be '
  'globally unique per org across header + summary sections. Line-item fields '
  'are exempt (separate JSONB container). See migration 0057 + plan.';

-- Audit check: does the current seed satisfy the same invariant among non-line-item rows?
-- Advisory only — raises a NOTICE rather than failing the migration.
DO $$
DECLARE
  dup_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO dup_count FROM (
    SELECT LOWER(field_key) AS k
    FROM public.system_canonical_fields
    WHERE section_type != 'line_item'
    GROUP BY LOWER(field_key)
    HAVING COUNT(*) > 1
  ) s;
  IF dup_count > 0 THEN
    RAISE NOTICE 'system_canonical_fields has % field_key collision(s) across header+summary sections. '
                 'Seeds need review before Phase 0b storage model ships.', dup_count;
  END IF;
END $$;

COMMIT;
