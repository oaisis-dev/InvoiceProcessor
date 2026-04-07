ALTER TABLE public.contact_requests DROP COLUMN IF EXISTS business_name;
ALTER TABLE public.contact_requests DROP COLUMN IF EXISTS demo_requested;
DELETE FROM public.platform_settings WHERE key = 'contact_notification_email';
