-- Fix: add 'platform' to notification_preferences category CHECK constraint
-- for consistency with activity_events and admin_notifications tables.

BEGIN;

-- Drop the existing CHECK constraint and recreate with 'platform' included.
-- PostgreSQL anonymous CHECK constraints are named: {table}_{column}_check
ALTER TABLE public.notification_preferences
  DROP CONSTRAINT IF EXISTS notification_preferences_category_check;

ALTER TABLE public.notification_preferences
  ADD CONSTRAINT notification_preferences_category_check
  CHECK (category IN ('invoice', 'member', 'email', 'system', 'platform'));

-- Also fix user_notifications for completeness (same issue)
ALTER TABLE public.user_notifications
  DROP CONSTRAINT IF EXISTS user_notifications_category_check;

ALTER TABLE public.user_notifications
  ADD CONSTRAINT user_notifications_category_check
  CHECK (category IN ('invoice', 'member', 'email', 'system', 'platform'));

COMMIT;
