-- Migration 0030: Switch platform_admins from Clerk to Google OAuth
-- Drop clerk_user_id column, make email the unique identity

ALTER TABLE public.platform_admins DROP CONSTRAINT IF EXISTS platform_admins_clerk_user_id_key;
ALTER TABLE public.platform_admins DROP COLUMN IF EXISTS clerk_user_id;

-- Make email unique (case-insensitive index already exists from 0028)
ALTER TABLE public.platform_admins ADD CONSTRAINT platform_admins_email_unique UNIQUE (email);
