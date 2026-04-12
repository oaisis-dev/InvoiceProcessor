BEGIN;

-- Add promotional pricing columns to subscription_plans
ALTER TABLE public.subscription_plans
  ADD COLUMN IF NOT EXISTS promo_price_dollars INT,
  ADD COLUMN IF NOT EXISTS promo_label TEXT,
  ADD COLUMN IF NOT EXISTS promo_max_slots INT,
  ADD COLUMN IF NOT EXISTS promo_payment_price_id TEXT;

-- Configure the Business plan (formerly Team Pro) as the single active plan
UPDATE public.subscription_plans
SET promo_price_dollars = 100,
    promo_label = 'Founding Customer',
    promo_max_slots = 20,
    price_cents = 29900,
    display_name = 'Business'
WHERE workspace_type = 'organization' AND tier = 'pro';

-- Deactivate all plans except Business
UPDATE public.subscription_plans
SET is_active = FALSE
WHERE NOT (workspace_type = 'organization' AND tier = 'pro');

COMMIT;
