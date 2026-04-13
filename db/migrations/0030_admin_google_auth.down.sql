-- Revert 0030: Restore clerk_user_id column
ALTER TABLE public.platform_admins DROP CONSTRAINT IF EXISTS platform_admins_email_unique;
ALTER TABLE public.platform_admins ADD COLUMN clerk_user_id TEXT;
