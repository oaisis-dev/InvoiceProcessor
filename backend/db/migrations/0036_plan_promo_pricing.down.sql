BEGIN;

-- Reactivate all plans
UPDATE public.subscription_plans SET is_active = TRUE;

-- Restore original Team Pro values
UPDATE public.subscription_plans
SET price_cents = 10000,
    display_name = 'Team Pro',
    promo_price_dollars = NULL,
    promo_label = NULL,
    promo_max_slots = NULL,
    promo_payment_price_id = NULL
WHERE workspace_type = 'organization' AND tier = 'pro';

-- Drop promo columns
ALTER TABLE public.subscription_plans
  DROP COLUMN IF EXISTS promo_price_dollars,
  DROP COLUMN IF EXISTS promo_label,
  DROP COLUMN IF EXISTS promo_max_slots,
  DROP COLUMN IF EXISTS promo_payment_price_id;

COMMIT;
