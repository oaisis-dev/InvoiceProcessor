BEGIN;

-- Remove Realtime publication first
ALTER PUBLICATION supabase_realtime DROP TABLE IF EXISTS public.user_notifications;

-- Drop RPCs
DROP FUNCTION IF EXISTS public.list_stale_activity_events(INTEGER);
DROP FUNCTION IF EXISTS public.append_activity_event(
  UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT
);

-- Drop tables in reverse dependency order
DROP TABLE IF EXISTS public.notification_deliveries;
DROP TABLE IF EXISTS public.admin_notifications;
DROP TABLE IF EXISTS public.notification_preferences;
DROP TABLE IF EXISTS public.user_notifications;
DROP TABLE IF EXISTS public.activity_events;

COMMIT;
