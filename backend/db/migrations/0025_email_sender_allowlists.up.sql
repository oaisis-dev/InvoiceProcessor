BEGIN;

CREATE TABLE IF NOT EXISTS public.email_allowed_senders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  location_id UUID REFERENCES public.locations(id) ON DELETE CASCADE,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  email_address TEXT NOT NULL CHECK (BTRIM(email_address) <> ''),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.email_sender_recommendations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES public.locations(id) ON DELETE CASCADE,
  email_account_id UUID REFERENCES public.email_accounts(id) ON DELETE SET NULL,
  sender_email TEXT NOT NULL CHECK (BTRIM(sender_email) <> ''),
  sender_name TEXT,
  sample_subject TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'dismissed')),
  source_reason TEXT NOT NULL DEFAULT 'subject_keyword_match'
    CHECK (source_reason IN ('subject_keyword_match')),
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  seen_count INTEGER NOT NULL DEFAULT 1 CHECK (seen_count >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_email_allowed_senders_scope_email_unique
  ON public.email_allowed_senders (
    org_id,
    COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid),
    LOWER(BTRIM(email_address))
  );

CREATE INDEX IF NOT EXISTS idx_email_allowed_senders_org_location
  ON public.email_allowed_senders(org_id, location_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_email_sender_recommendations_scope_sender_unique
  ON public.email_sender_recommendations (
    org_id,
    location_id,
    LOWER(BTRIM(sender_email))
  );

CREATE INDEX IF NOT EXISTS idx_email_sender_recommendations_org_status_last_seen
  ON public.email_sender_recommendations(org_id, status, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_sender_recommendations_location_status_last_seen
  ON public.email_sender_recommendations(location_id, status, last_seen_at DESC);

DROP TRIGGER IF EXISTS trg_email_allowed_senders_set_updated_at ON public.email_allowed_senders;
CREATE TRIGGER trg_email_allowed_senders_set_updated_at
BEFORE UPDATE ON public.email_allowed_senders
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_email_sender_recommendations_set_updated_at ON public.email_sender_recommendations;
CREATE TRIGGER trg_email_sender_recommendations_set_updated_at
BEFORE UPDATE ON public.email_sender_recommendations
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.email_allowed_senders (org_id, location_id, created_by, email_address)
SELECT DISTINCT
  vr.org_id,
  NULL::uuid,
  NULL::uuid,
  LOWER(BTRIM(email_address))
FROM public.vendor_rules vr
CROSS JOIN LATERAL UNNEST(vr.approved_emails) AS email_address
WHERE BTRIM(email_address) <> ''
ON CONFLICT DO NOTHING;

ALTER TABLE public.email_allowed_senders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_sender_recommendations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS email_allowed_senders_select_owner_manager ON public.email_allowed_senders;
DROP POLICY IF EXISTS email_allowed_senders_insert_owner_only ON public.email_allowed_senders;
DROP POLICY IF EXISTS email_allowed_senders_update_owner_only ON public.email_allowed_senders;
DROP POLICY IF EXISTS email_allowed_senders_delete_owner_only ON public.email_allowed_senders;

CREATE POLICY email_allowed_senders_select_owner_manager
  ON public.email_allowed_senders FOR SELECT
  USING (
    org_id = public.current_user_org_id()
    AND public.current_user_role() IN ('admin', 'manager')
  );

CREATE POLICY email_allowed_senders_insert_owner_only
  ON public.email_allowed_senders FOR INSERT
  WITH CHECK (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  );

CREATE POLICY email_allowed_senders_update_owner_only
  ON public.email_allowed_senders FOR UPDATE
  USING (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  )
  WITH CHECK (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  );

CREATE POLICY email_allowed_senders_delete_owner_only
  ON public.email_allowed_senders FOR DELETE
  USING (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  );

DROP POLICY IF EXISTS email_sender_recommendations_select_owner_manager ON public.email_sender_recommendations;
DROP POLICY IF EXISTS email_sender_recommendations_insert_owner_only ON public.email_sender_recommendations;
DROP POLICY IF EXISTS email_sender_recommendations_update_owner_only ON public.email_sender_recommendations;
DROP POLICY IF EXISTS email_sender_recommendations_delete_owner_only ON public.email_sender_recommendations;

CREATE POLICY email_sender_recommendations_select_owner_manager
  ON public.email_sender_recommendations FOR SELECT
  USING (
    org_id = public.current_user_org_id()
    AND public.current_user_role() IN ('admin', 'manager')
  );

CREATE POLICY email_sender_recommendations_insert_owner_only
  ON public.email_sender_recommendations FOR INSERT
  WITH CHECK (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  );

CREATE POLICY email_sender_recommendations_update_owner_only
  ON public.email_sender_recommendations FOR UPDATE
  USING (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  )
  WITH CHECK (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  );

CREATE POLICY email_sender_recommendations_delete_owner_only
  ON public.email_sender_recommendations FOR DELETE
  USING (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  );

COMMIT;
