BEGIN;
UPDATE public.subscription_plans
SET is_active = FALSE,
    display_name = 'Team Free',
    monthly_invoice_limit = 10,
    max_users = 3,
    sort_order = 3
WHERE workspace_type = 'organization' AND tier = 'free';
COMMIT;
