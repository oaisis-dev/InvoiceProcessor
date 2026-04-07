BEGIN;

DROP FUNCTION IF EXISTS public.get_subscription_usage(UUID);

DROP INDEX IF EXISTS public.idx_invoices_org_uploaded_at;

DROP INDEX IF EXISTS public.idx_contact_requests_status;
DROP TABLE IF EXISTS public.contact_requests;

DROP INDEX IF EXISTS public.idx_organizations_payment_subscription_id;
DROP INDEX IF EXISTS public.idx_organizations_payment_customer_id;

ALTER TABLE public.organizations
    DROP CONSTRAINT IF EXISTS organizations_subscription_status_check;

ALTER TABLE public.organizations
    DROP COLUMN IF EXISTS plan_id,
    DROP COLUMN IF EXISTS payment_customer_id,
    DROP COLUMN IF EXISTS payment_subscription_id,
    DROP COLUMN IF EXISTS payment_provider,
    DROP COLUMN IF EXISTS subscription_status,
    DROP COLUMN IF EXISTS grace_period_end,
    DROP COLUMN IF EXISTS monthly_invoice_limit,
    DROP COLUMN IF EXISTS max_users;

DROP TRIGGER IF EXISTS trg_subscription_plans_set_updated_at
    ON public.subscription_plans;
DROP TABLE IF EXISTS public.subscription_plans;

COMMIT;
