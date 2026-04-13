BEGIN;

-- ---------------------------------------------------------------------------
-- 1) Subscription plans catalog (admin-managed)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.subscription_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_type TEXT NOT NULL,
    tier TEXT NOT NULL,
    display_name TEXT NOT NULL,
    monthly_invoice_limit INT NOT NULL,
    max_users INT NOT NULL,
    price_cents INT NOT NULL DEFAULT 0,
    payment_price_id TEXT,
    features JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (workspace_type, tier)
);

ALTER TABLE public.subscription_plans
    DROP CONSTRAINT IF EXISTS subscription_plans_workspace_type_check;

ALTER TABLE public.subscription_plans
    ADD CONSTRAINT subscription_plans_workspace_type_check
    CHECK (workspace_type IN ('individual', 'organization'));

DROP TRIGGER IF EXISTS trg_subscription_plans_set_updated_at
    ON public.subscription_plans;

CREATE TRIGGER trg_subscription_plans_set_updated_at
BEFORE UPDATE ON public.subscription_plans
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- Seed default plans
INSERT INTO public.subscription_plans
    (workspace_type, tier, display_name, monthly_invoice_limit, max_users, price_cents, payment_price_id, features, sort_order)
VALUES
    ('individual',   'free',       'Free',       10,   1,   0,     NULL, '["10 invoices/month", "1 user", "Web upload"]'::jsonb, 1),
    ('individual',   'pro',        'Pro',        100,  1,   3000,  NULL, '["100 invoices/month", "1 user", "Email intake", "Priority processing"]'::jsonb, 2),
    ('organization', 'free',       'Team Free',  10,   3,   0,     NULL, '["10 invoices/month", "Up to 3 users", "Web upload"]'::jsonb, 3),
    ('organization', 'pro',        'Team Pro',   100,  10,  10000, NULL, '["100 invoices/month", "Up to 10 users", "Email intake", "Priority processing"]'::jsonb, 4),
    ('organization', 'enterprise', 'Enterprise', 9999, 999, 0,     NULL, '["Unlimited invoices", "Unlimited users", "Dedicated support", "Custom integrations"]'::jsonb, 5)
ON CONFLICT (workspace_type, tier) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2) Add subscription columns to organizations
-- ---------------------------------------------------------------------------

ALTER TABLE public.organizations
    ADD COLUMN IF NOT EXISTS plan_id UUID REFERENCES public.subscription_plans(id),
    ADD COLUMN IF NOT EXISTS payment_customer_id TEXT,
    ADD COLUMN IF NOT EXISTS payment_subscription_id TEXT,
    ADD COLUMN IF NOT EXISTS payment_provider TEXT,
    ADD COLUMN IF NOT EXISTS subscription_status TEXT NOT NULL DEFAULT 'active',
    ADD COLUMN IF NOT EXISTS grace_period_end TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS monthly_invoice_limit INT NOT NULL DEFAULT 10,
    ADD COLUMN IF NOT EXISTS max_users INT NOT NULL DEFAULT 3;

ALTER TABLE public.organizations
    DROP CONSTRAINT IF EXISTS organizations_subscription_status_check;

ALTER TABLE public.organizations
    ADD CONSTRAINT organizations_subscription_status_check
    CHECK (subscription_status IN ('active', 'past_due', 'canceled'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_organizations_payment_customer_id
    ON public.organizations (payment_customer_id)
    WHERE payment_customer_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_organizations_payment_subscription_id
    ON public.organizations (payment_subscription_id)
    WHERE payment_subscription_id IS NOT NULL;

-- Assign existing orgs to enterprise plan so they are not disrupted.
-- Match workspace_type for proper FK alignment.
UPDATE public.organizations AS o
SET plan_id = (
        SELECT sp.id
        FROM public.subscription_plans sp
        WHERE sp.tier = 'enterprise'
          AND sp.workspace_type = o.workspace_type
        LIMIT 1
    ),
    monthly_invoice_limit = 9999,
    max_users = 999
WHERE o.plan_id IS NULL;

-- Fallback: if any org still has no plan (e.g. individual with no matching
-- enterprise plan), assign the organization enterprise plan.
UPDATE public.organizations
SET plan_id = (
        SELECT id FROM public.subscription_plans
        WHERE tier = 'enterprise'
        LIMIT 1
    )
WHERE plan_id IS NULL;

-- ---------------------------------------------------------------------------
-- 3) Contact requests table (enterprise inquiries)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.contact_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    message TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.contact_requests
    DROP CONSTRAINT IF EXISTS contact_requests_status_check;

ALTER TABLE public.contact_requests
    ADD CONSTRAINT contact_requests_status_check
    CHECK (status IN ('pending', 'contacted', 'resolved'));

CREATE INDEX IF NOT EXISTS idx_contact_requests_status
    ON public.contact_requests (status, created_at DESC);

-- ---------------------------------------------------------------------------
-- 4) Index for fast monthly invoice count
-- ---------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_invoices_org_uploaded_at
    ON public.invoices (org_id, uploaded_at);

-- ---------------------------------------------------------------------------
-- 5) RPC: get_subscription_usage
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_subscription_usage(p_org_id UUID)
RETURNS TABLE (
    monthly_invoice_count BIGINT,
    active_user_count BIGINT,
    monthly_invoice_limit INT,
    max_users INT,
    workspace_type TEXT,
    plan_id UUID,
    subscription_status TEXT,
    grace_period_end TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_month_start TIMESTAMPTZ;
BEGIN
    v_month_start := date_trunc('month', now());

    RETURN QUERY
    SELECT
        (SELECT count(*)
         FROM public.invoices i
         WHERE i.org_id = p_org_id
           AND i.uploaded_at >= v_month_start
        ) AS monthly_invoice_count,
        (SELECT count(*)
         FROM public.users u
         WHERE u.org_id = p_org_id
           AND u.is_active = TRUE
        ) AS active_user_count,
        o.monthly_invoice_limit,
        o.max_users,
        o.workspace_type,
        o.plan_id,
        o.subscription_status,
        o.grace_period_end
    FROM public.organizations o
    WHERE o.id = p_org_id;
END;
$$;

COMMIT;
