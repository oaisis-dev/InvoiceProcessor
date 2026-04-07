-- Add resource_type and resource_id to user_notifications so the frontend
-- can build navigation routes without depending on backend-rendered cta_url.

ALTER TABLE user_notifications
  ADD COLUMN resource_type TEXT,
  ADD COLUMN resource_id TEXT;

-- Backfill from linked activity_events
UPDATE user_notifications un
SET resource_type = ae.resource_type,
    resource_id   = ae.resource_id
FROM activity_events ae
WHERE un.activity_event_id = ae.id
  AND ae.resource_type IS NOT NULL;
