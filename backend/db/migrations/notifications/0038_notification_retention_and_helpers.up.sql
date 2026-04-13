-- Phase 5: Retention cleanup RPC + delivery retry helper

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. RPC: cleanup_old_notifications — retention policy
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cleanup_old_notifications(
  p_notification_days INTEGER DEFAULT 90,
  p_event_days INTEGER DEFAULT 365
)
RETURNS TABLE(notifications_deleted BIGINT, events_deleted BIGINT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_notif_deleted BIGINT := 0;
  v_event_deleted BIGINT := 0;
BEGIN
  -- Delete old user notifications (cascades to notification_deliveries)
  WITH deleted AS (
    DELETE FROM public.user_notifications
    WHERE created_at < NOW() - (p_notification_days || ' days')::INTERVAL
    RETURNING id
  )
  SELECT COUNT(*) INTO v_notif_deleted FROM deleted;

  -- Delete old admin notifications (cascades to notification_deliveries)
  WITH deleted AS (
    DELETE FROM public.admin_notifications
    WHERE created_at < NOW() - (p_notification_days || ' days')::INTERVAL
    RETURNING id
  )
  SELECT v_notif_deleted + COUNT(*) INTO v_notif_deleted FROM deleted;

  -- Delete old dispatched/skipped/failed activity events (no FK deps from
  -- user_notifications since those are already deleted above)
  WITH deleted AS (
    DELETE FROM public.activity_events
    WHERE created_at < NOW() - (p_event_days || ' days')::INTERVAL
      AND notification_status IN ('dispatched', 'skipped', 'failed')
    RETURNING id
  )
  SELECT COUNT(*) INTO v_event_deleted FROM deleted;

  RETURN QUERY SELECT v_notif_deleted, v_event_deleted;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. RPC: increment_delivery_retry_count — atomic counter bump
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.increment_delivery_retry_count(
  p_delivery_id UUID
)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.notification_deliveries
  SET retry_count = retry_count + 1
  WHERE id = p_delivery_id;
$$;

COMMIT;
