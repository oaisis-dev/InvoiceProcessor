BEGIN;

-- =============================================================================
-- 0036_activity_journal_notifications.up.sql
-- Activity journal + notification system: 5 tables + 1 RPC function.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. activity_events — server-only audit/activity journal
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.activity_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,  -- NULLABLE for platform events
  actor_user_id UUID,  -- who triggered the event (NULL for system events)
  event_type TEXT NOT NULL CHECK (event_type IN (
    -- Invoice events (7)
    'invoice.upload_batch_started',
    'invoice.ready_for_review',
    'invoice.processing_failed',
    'invoice.needs_attention',
    'invoice.approved',
    'invoice.exported',
    'invoice.retry_requested',
    'invoice.corrected',
    'invoice.deleted',
    -- Member events (4)
    'member.invite_accepted',
    'member.invite_declined',
    'member.role_changed',
    'member.deactivated',
    -- Email inbox events (3)
    'email.inbox_verification_failed',
    'email.inbox_auto_paused',
    'email.inbox_disconnected',
    -- System events (1)
    'system.config_updated',
    -- Platform events (3)
    'platform.user_signup',
    'platform.org_created',
    'platform.subscription_changed'
  )),
  category TEXT NOT NULL CHECK (category IN (
    'invoice', 'member', 'email', 'system', 'platform'
  )),
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
  resource_type TEXT,
  resource_id TEXT,
  notification_policy TEXT NOT NULL CHECK (notification_policy IN (
    'actor_only',
    'uploader_or_managers',
    'owners_only',
    'owners_and_affected',
    'standard',
    'platform_admins'
  )),
  payload JSONB NOT NULL DEFAULT '{}',
  dedupe_key TEXT,
  notification_status TEXT NOT NULL DEFAULT 'pending' CHECK (notification_status IN (
    'pending', 'processing', 'dispatched', 'skipped', 'failed'
  )),
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

-- Dedupe index: prevent duplicate events for the same logical action
CREATE UNIQUE INDEX IF NOT EXISTS idx_activity_events_dedupe_key
  ON public.activity_events (dedupe_key) WHERE dedupe_key IS NOT NULL;

-- Query by resource (e.g. invoice history)
CREATE INDEX IF NOT EXISTS idx_activity_events_resource
  ON public.activity_events (org_id, resource_type, resource_id, created_at DESC);

-- Dispatcher: find pending/processing events
CREATE INDEX IF NOT EXISTS idx_activity_events_pending
  ON public.activity_events (notification_status, created_at)
  WHERE notification_status IN ('pending', 'processing');

ALTER TABLE public.activity_events ENABLE ROW LEVEL SECURITY;
-- No SELECT policy — only service_role can read.

-- ---------------------------------------------------------------------------
-- 2. user_notifications — Realtime-published, per-user notification inbox
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  activity_event_id UUID NOT NULL REFERENCES public.activity_events(id) ON DELETE CASCADE,
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  recipient_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  recipient_external_id TEXT NOT NULL,  -- Clerk external ID for RLS matching
  category TEXT NOT NULL CHECK (category IN (
    'invoice', 'member', 'email', 'system'
  )),
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
  title TEXT NOT NULL,
  body TEXT,
  cta_url TEXT,
  is_unread BOOLEAN NOT NULL DEFAULT TRUE,
  read_at TIMESTAMPTZ,
  dismissed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One notification per event per user
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_notifications_event_user
  ON public.user_notifications (activity_event_id, recipient_user_id);

-- User inbox query: unread first, most recent, exclude dismissed
CREATE INDEX IF NOT EXISTS idx_user_notifications_inbox
  ON public.user_notifications (recipient_user_id, is_unread, created_at DESC)
  WHERE dismissed_at IS NULL;

ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;

-- Users can view their own notifications via Clerk external ID from JWT
CREATE POLICY "Users can view their own notifications"
  ON public.user_notifications FOR SELECT
  USING (recipient_external_id = current_user_external_id());

CREATE POLICY "Users can update their own notifications"
  ON public.user_notifications FOR UPDATE
  USING (recipient_external_id = current_user_external_id());

-- Publish to Supabase Realtime for live notification updates
ALTER PUBLICATION supabase_realtime ADD TABLE public.user_notifications;

-- ---------------------------------------------------------------------------
-- 3. notification_preferences — per-user, per-org, per-category settings
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notification_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN (
    'invoice', 'member', 'email', 'system'
  )),
  in_app_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  email_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  minimum_severity TEXT NOT NULL DEFAULT 'info' CHECK (minimum_severity IN (
    'info', 'warning', 'critical'
  )),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One preference row per user/org/category
CREATE UNIQUE INDEX IF NOT EXISTS idx_notification_preferences_unique
  ON public.notification_preferences (user_id, org_id, category);

ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own preferences"
  ON public.notification_preferences FOR SELECT
  USING (user_id IN (
    SELECT id FROM public.users WHERE external_id = current_user_external_id()
  ));

CREATE POLICY "Users can manage their own preferences"
  ON public.notification_preferences FOR ALL
  USING (user_id IN (
    SELECT id FROM public.users WHERE external_id = current_user_external_id()
  ));

DROP TRIGGER IF EXISTS trg_notification_preferences_set_updated_at ON public.notification_preferences;
CREATE TRIGGER trg_notification_preferences_set_updated_at
BEFORE UPDATE ON public.notification_preferences
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. admin_notifications — platform admin notification inbox (server-only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  activity_event_id UUID NOT NULL REFERENCES public.activity_events(id) ON DELETE CASCADE,
  admin_id UUID NOT NULL REFERENCES public.platform_admins(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN (
    'invoice', 'member', 'email', 'system', 'platform'
  )),
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
  title TEXT NOT NULL,
  body TEXT,
  cta_url TEXT,
  is_unread BOOLEAN NOT NULL DEFAULT TRUE,
  read_at TIMESTAMPTZ,
  dismissed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One notification per event per admin
CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_notifications_event_admin
  ON public.admin_notifications (activity_event_id, admin_id);

-- Admin inbox query
CREATE INDEX IF NOT EXISTS idx_admin_notifications_inbox
  ON public.admin_notifications (admin_id, is_unread, created_at DESC)
  WHERE dismissed_at IS NULL;

ALTER TABLE public.admin_notifications ENABLE ROW LEVEL SECURITY;
-- No client SELECT policy — admin app uses service_role via backend-api.

-- ---------------------------------------------------------------------------
-- 5. notification_deliveries — tracks email delivery status (server-only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notification_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_notification_id UUID REFERENCES public.user_notifications(id) ON DELETE CASCADE,
  admin_notification_id UUID REFERENCES public.admin_notifications(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('email')),
  provider TEXT NOT NULL,
  provider_message_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
    'pending', 'sent', 'delivered', 'failed', 'bounced'
  )),
  error_message TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Exactly one of user_notification_id or admin_notification_id must be set
  CONSTRAINT chk_delivery_target CHECK (
    (user_notification_id IS NOT NULL AND admin_notification_id IS NULL) OR
    (user_notification_id IS NULL AND admin_notification_id IS NOT NULL)
  )
);

-- One delivery per channel per user notification
CREATE UNIQUE INDEX IF NOT EXISTS idx_notification_deliveries_user_channel
  ON public.notification_deliveries (user_notification_id, channel)
  WHERE user_notification_id IS NOT NULL;

-- One delivery per channel per admin notification
CREATE UNIQUE INDEX IF NOT EXISTS idx_notification_deliveries_admin_channel
  ON public.notification_deliveries (admin_notification_id, channel)
  WHERE admin_notification_id IS NOT NULL;

-- Dispatcher: find pending/failed deliveries for retry
CREATE INDEX IF NOT EXISTS idx_notification_deliveries_pending
  ON public.notification_deliveries (status, created_at)
  WHERE status IN ('pending', 'failed');

ALTER TABLE public.notification_deliveries ENABLE ROW LEVEL SECURITY;
-- No client SELECT policy — server-only table.

DROP TRIGGER IF EXISTS trg_notification_deliveries_set_updated_at ON public.notification_deliveries;
CREATE TRIGGER trg_notification_deliveries_set_updated_at
BEFORE UPDATE ON public.notification_deliveries
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 6. RPC: list_stale_activity_events — find stuck pending/processing events
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_stale_activity_events(
  p_older_than_minutes INTEGER DEFAULT 2
)
RETURNS SETOF public.activity_events
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT *
  FROM public.activity_events
  WHERE notification_status IN ('pending', 'processing')
    AND created_at < NOW() - (p_older_than_minutes || ' minutes')::INTERVAL
  ORDER BY created_at ASC;
$$;

-- ---------------------------------------------------------------------------
-- 7. RPC: append_activity_event — idempotent insert with dedupe
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.append_activity_event(
  p_org_id UUID,
  p_actor_user_id UUID,
  p_event_type TEXT,
  p_category TEXT,
  p_severity TEXT,
  p_resource_type TEXT,
  p_resource_id TEXT,
  p_notification_policy TEXT,
  p_payload JSONB DEFAULT '{}',
  p_dedupe_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  INSERT INTO public.activity_events (
    org_id, actor_user_id, event_type, category, severity,
    resource_type, resource_id, notification_policy, payload, dedupe_key
  ) VALUES (
    p_org_id, p_actor_user_id, p_event_type, p_category, p_severity,
    p_resource_type, p_resource_id, p_notification_policy, p_payload, p_dedupe_key
  )
  ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL
  DO NOTHING
  RETURNING id INTO v_id;

  RETURN v_id;  -- NULL if deduplicated
END;
$$;

COMMIT;
