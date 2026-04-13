-- 0004_rebrand_to_oaisis.down.sql
-- Revert to Twin Peaks branding.

BEGIN;

UPDATE organizations SET name = 'Twin Peaks Restaurant Group', slug = 'twin-peaks'
WHERE id = 'a0000000-0000-4000-8000-000000000001'::uuid;

UPDATE users SET email = 'staff@twinpeaks.example.com', display_name = 'Audrey Horne'
WHERE id = 'c0000000-0000-4000-8000-000000000001'::uuid;

UPDATE users SET email = 'admin@twinpeaks.example.com', display_name = 'Dale Cooper'
WHERE id = 'c0000000-0000-4000-8000-000000000002'::uuid;

UPDATE locations SET name = 'Twin Peaks - Frisco', address = '3401 Preston Rd, Frisco, TX 75034'
WHERE id = 'b0000000-0000-4000-8000-000000000001'::uuid;

UPDATE locations SET name = 'Twin Peaks - Plano', address = '8000 Coit Rd, Plano, TX 75025'
WHERE id = 'b0000000-0000-4000-8000-000000000002'::uuid;

UPDATE locations SET name = 'Twin Peaks - Allen', address = '190 E Stacy Rd, Allen, TX 75002'
WHERE id = 'b0000000-0000-4000-8000-000000000003'::uuid;

COMMIT;
