-- Delete all users except hello@openoaisis.com
-- Foreign keys to users use ON DELETE SET NULL, so related rows are safe.
--
-- Usage: psql $DATABASE_URL -f db/scripts/delete_users_except_protected.sql

BEGIN;

-- Preview what will be deleted
SELECT id, email, role, org_id, created_at
FROM public.users
WHERE email <> 'hello@openoaisis.com';

-- Delete
DELETE FROM public.users
WHERE email <> 'hello@openoaisis.com';

-- Confirm who remains
SELECT id, email, role, org_id, created_at
FROM public.users;

COMMIT;
