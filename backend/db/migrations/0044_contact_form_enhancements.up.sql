-- Add business_name and demo_requested to contact_requests
ALTER TABLE public.contact_requests ADD COLUMN IF NOT EXISTS business_name TEXT;
ALTER TABLE public.contact_requests ADD COLUMN IF NOT EXISTS demo_requested BOOLEAN NOT NULL DEFAULT false;

-- Seed configurable notification email for contact form submissions
INSERT INTO public.platform_settings (key, value, description)
VALUES (
    'contact_notification_email',
    '"agent@openoaisis.com"'::jsonb,
    'Email address that receives contact form notification emails. Configurable from the admin dashboard.'
)
ON CONFLICT (key) DO NOTHING;
