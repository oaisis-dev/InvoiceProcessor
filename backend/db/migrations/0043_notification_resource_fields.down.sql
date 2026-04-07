ALTER TABLE user_notifications
  DROP COLUMN IF EXISTS resource_type,
  DROP COLUMN IF EXISTS resource_id;
