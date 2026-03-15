BEGIN;

CREATE TABLE IF NOT EXISTS public.email_sender_discovery_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES public.locations(id) ON DELETE CASCADE,
  email_account_id UUID REFERENCES public.email_accounts(id) ON DELETE SET NULL,
  message_id TEXT NOT NULL CHECK (BTRIM(message_id) <> ''),
  sender_email TEXT NOT NULL CHECK (BTRIM(sender_email) <> ''),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_email_sender_discovery_events_message_unique
  ON public.email_sender_discovery_events (org_id, location_id, message_id);

CREATE INDEX IF NOT EXISTS idx_email_sender_discovery_events_sender
  ON public.email_sender_discovery_events (org_id, location_id, LOWER(BTRIM(sender_email)));

ALTER TABLE public.email_sender_discovery_events ENABLE ROW LEVEL SECURITY;

COMMIT;
