BEGIN;

-- Migration 0034: Org-level recommendation tables for unresolved labels and categories.
-- These surface items for org admin review in the Settings Workbench.

-- ============================================================================
-- 1. org_term_recommendations — unresolved raw labels for org admin
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.org_term_recommendations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  raw_label TEXT NOT NULL CHECK (BTRIM(raw_label) <> ''),
  section_type TEXT NOT NULL CHECK (section_type IN ('header', 'line_item', 'summary')),
  vendor_name TEXT,
  suggested_field_key TEXT,
  occurrence_count INTEGER NOT NULL DEFAULT 1,
  sample_invoice_id UUID REFERENCES public.invoices(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved', 'dismissed')),
  resolved_mapping_id UUID REFERENCES public.org_term_mappings(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'pipeline' CHECK (source IN ('pipeline', 'reviewer_correction')),
  recommendation_type TEXT NOT NULL DEFAULT 'field_mapping'
    CHECK (recommendation_type IN ('field_mapping', 'setting_hint', 'parse_failure')),
  context JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_org_term_recommendations_org_status
  ON public.org_term_recommendations (org_id, status);

DROP TRIGGER IF EXISTS trg_org_term_recommendations_set_updated_at ON public.org_term_recommendations;
CREATE TRIGGER trg_org_term_recommendations_set_updated_at
BEFORE UPDATE ON public.org_term_recommendations
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- RLS
ALTER TABLE public.org_term_recommendations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view org term recommendations in their org"
  ON public.org_term_recommendations FOR SELECT
  USING (org_id = current_user_org_id());

CREATE POLICY "Users can insert org term recommendations in their org"
  ON public.org_term_recommendations FOR INSERT
  WITH CHECK (org_id = current_user_org_id());

CREATE POLICY "Users can update org term recommendations in their org"
  ON public.org_term_recommendations FOR UPDATE
  USING (org_id = current_user_org_id())
  WITH CHECK (org_id = current_user_org_id());

CREATE POLICY "Users can delete org term recommendations in their org"
  ON public.org_term_recommendations FOR DELETE
  USING (org_id = current_user_org_id());

-- ============================================================================
-- 2. org_category_recommendations — unresolved categories for org admin
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.org_category_recommendations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  raw_description TEXT NOT NULL CHECK (BTRIM(raw_description) <> ''),
  vendor_name TEXT,
  suggested_category_code TEXT,
  occurrence_count INTEGER NOT NULL DEFAULT 1,
  sample_invoice_id UUID REFERENCES public.invoices(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved', 'dismissed')),
  resolved_rule_id UUID REFERENCES public.org_category_rules(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'pipeline' CHECK (source IN ('pipeline', 'reviewer_correction')),
  context JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_org_category_recommendations_org_status
  ON public.org_category_recommendations (org_id, status);

DROP TRIGGER IF EXISTS trg_org_category_recommendations_set_updated_at ON public.org_category_recommendations;
CREATE TRIGGER trg_org_category_recommendations_set_updated_at
BEFORE UPDATE ON public.org_category_recommendations
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- RLS
ALTER TABLE public.org_category_recommendations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view org category recommendations in their org"
  ON public.org_category_recommendations FOR SELECT
  USING (org_id = current_user_org_id());

CREATE POLICY "Users can insert org category recommendations in their org"
  ON public.org_category_recommendations FOR INSERT
  WITH CHECK (org_id = current_user_org_id());

CREATE POLICY "Users can update org category recommendations in their org"
  ON public.org_category_recommendations FOR UPDATE
  USING (org_id = current_user_org_id())
  WITH CHECK (org_id = current_user_org_id());

CREATE POLICY "Users can delete org category recommendations in their org"
  ON public.org_category_recommendations FOR DELETE
  USING (org_id = current_user_org_id());

COMMIT;
