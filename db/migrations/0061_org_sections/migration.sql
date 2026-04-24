-- =============================================================================
-- 0061_org_sections — first-class per-org canonical-field sections (renumbered from 0058)
-- =============================================================================
--
-- Phase 5c (Tranche A tail).
--
-- Before this migration, `org_canonical_fields.section_type` was constrained
-- to a hardcoded enum of three values: 'header', 'summary', 'line_item'.
-- Tranche B needs operators to add custom sections via the Configure Fields
-- panel (e.g. "Delivery", "Compliance"), so this migration:
--
--   1. Creates `org_sections`, a per-org registry of section keys with
--      display names, ordering, active flags, and an `is_system` marker
--      that protects the three seeded rows from rename/delete.
--   2. Seeds the three system rows (header / summary / line_item) per-org
--      for every existing organization.
--   3. Relaxes the hardcoded CHECK on `org_canonical_fields.section_type`.
--      Validation moves to the service layer: the worker now validates the
--      section key against the org's `org_sections` list before inserting a
--      canonical field. `line_item` remains semantically special at the
--      storage layer (partial unique index below is unchanged from 0060).
--
-- Rollback: drop the table + restore the CHECK. Existing canonical fields
-- will survive either way because their section_type values are still legal
-- under the old enum (we only seed `header` / `summary` / `line_item`).
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.org_sections (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  key           TEXT        NOT NULL,
  display_name  TEXT        NOT NULL,
  sort_order    INT         NOT NULL DEFAULT 100,
  is_active     BOOLEAN     NOT NULL DEFAULT TRUE,
  is_system     BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Keys unique per-org (case-insensitive). Matches the lookup patterns used by
-- OrgSectionsService / OrgCanonicalFieldService.
CREATE UNIQUE INDEX IF NOT EXISTS idx_org_sections_org_key_ci
  ON public.org_sections (org_id, LOWER(key));

CREATE INDEX IF NOT EXISTS idx_org_sections_org_active
  ON public.org_sections (org_id, is_active);

COMMENT ON TABLE public.org_sections IS
  'Phase 5c: per-org canonical-field section registry. Replaces the hardcoded '
  'header/summary/line_item enum on org_canonical_fields.section_type. '
  'is_system rows are seeded per-org and cannot be renamed or deleted via '
  'OrgSectionsService (updates restricted to is_active flips).';

-- -----------------------------------------------------------------------------
-- Seed the three system rows for every existing organization.
-- -----------------------------------------------------------------------------

INSERT INTO public.org_sections (org_id, key, display_name, sort_order, is_system)
SELECT o.id, s.key, s.display_name, s.sort_order, TRUE
FROM public.organizations o
CROSS JOIN (VALUES
  ('header',    'Header',     10),
  ('summary',   'Summary',    20),
  ('line_item', 'Line Items', 30)
) AS s(key, display_name, sort_order)
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Relax the CHECK constraint on org_canonical_fields.section_type.
-- Validation moves to OrgCanonicalFieldService.createCustom (rejects unknown
-- keys with HTTP 400 before the INSERT runs, so bogus inputs don't slip past
-- the relaxed DB shape).
-- -----------------------------------------------------------------------------

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    WHERE t.relname = 'org_canonical_fields'
      AND c.conname = 'org_canonical_fields_section_type_check'
  ) THEN
    ALTER TABLE public.org_canonical_fields
      DROP CONSTRAINT org_canonical_fields_section_type_check;
  END IF;
END $$;

-- NOTE: the partial unique index from 0060 stays in place:
--   UNIQUE (org_id, LOWER(field_key)) WHERE section_type != 'line_item'
-- This still enforces cross-section field_key uniqueness for all non-
-- line-item sections — whether header / summary or operator-created.
