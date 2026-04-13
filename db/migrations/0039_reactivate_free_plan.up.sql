BEGIN;
UPDATE public.subscription_plans
SET is_active = TRUE,
    display_name = 'Free',
    monthly_invoice_limit = 10,
    max_users = 2,
    sort_order = 1,
    features = '["10 invoices/month", "Up to 2 users", "Web upload", "Excel export"]'::jsonb
WHERE workspace_type = 'organization' AND tier = 'free';
COMMIT;
