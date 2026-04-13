-- Remove Stripe price IDs from paid plans
UPDATE subscription_plans
SET payment_price_id = NULL,
    updated_at = now()
WHERE tier = 'pro';
