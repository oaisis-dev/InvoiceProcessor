-- Set Stripe price IDs for paid plans
UPDATE subscription_plans
SET payment_price_id = 'price_1T8SToRzddkMY3EPlESWQpx2',
    updated_at = now()
WHERE tier = 'pro'
  AND is_active = true;
