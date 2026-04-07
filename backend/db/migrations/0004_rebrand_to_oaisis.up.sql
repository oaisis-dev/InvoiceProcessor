-- 0004_rebrand_to_oaisis.up.sql
-- Rebrand Twin Peaks seed data to OAISIS for development/testing.

BEGIN;

-- 1. Organization
UPDATE organizations
SET name = 'OAISIS', slug = 'oaisis'
WHERE id = 'a0000000-0000-4000-8000-000000000001'::uuid;

-- 2. Users — update emails to real accounts
UPDATE users SET email = 'hello@openoaisis.com', display_name = 'OAISIS Admin'
WHERE id = 'c0000000-0000-4000-8000-000000000001'::uuid;

UPDATE users SET email = 'yaw@openoaisis.com', display_name = 'Yaw'
WHERE id = 'c0000000-0000-4000-8000-000000000002'::uuid;

-- 3. Locations — rebrand to OAISIS
UPDATE locations SET name = 'OAISIS - HQ', address = NULL
WHERE id = 'b0000000-0000-4000-8000-000000000001'::uuid;

UPDATE locations SET name = 'OAISIS - Office 2', address = NULL
WHERE id = 'b0000000-0000-4000-8000-000000000002'::uuid;

UPDATE locations SET name = 'OAISIS - Office 3', address = NULL
WHERE id = 'b0000000-0000-4000-8000-000000000003'::uuid;

COMMIT;
