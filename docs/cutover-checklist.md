# Test-to-Live Cutover Checklist

Checklist for promoting Invoice Intelligence billing and webhook infrastructure from test/dev to production.

## Pre-Cutover

- [ ] All integration tests pass against Stripe test mode
- [ ] Clerk webhook handler verified in dev Clerk instance
- [ ] Telegram alerting confirmed (bot sends to ops chat in test mode)
- [ ] `.env.example` templates reviewed — no real secrets committed
- [ ] Google Secret Manager has all production secrets provisioned (see `infra/secrets.tf`)
- [ ] Stripe webhook endpoint registered in Stripe Dashboard (test mode)
- [ ] Stripe CLI forwarding tested locally (`scripts/stripe-webhook-forward.sh`)

## Stripe: Test → Live

- [ ] Switch Stripe Dashboard to live mode
- [ ] Create live webhook endpoint in Stripe Dashboard pointing to production URL
- [ ] Enable relevant events: `checkout.session.completed`, `customer.subscription.*`, `invoice.payment_succeeded`, `invoice.payment_failed`
- [ ] Copy live webhook signing secret (`whsec_live_...`) to Google Secret Manager
- [ ] Replace `STRIPE_SECRET_KEY` with live key (`sk_live_...`) in Secret Manager
- [ ] Replace `STRIPE_PUBLISHABLE_KEY` with live key (`pk_live_...`) in Secret Manager
- [ ] Update `STRIPE_PRICE_ID` to live price ID
- [ ] Verify first live webhook delivery in Stripe Dashboard → Webhooks → Logs
- [ ] Confirm Telegram alert fires for a simulated failure (send malformed test event)

## Clerk: Dev → Prod

- [ ] Production Clerk instance webhook endpoint configured
- [ ] `CLERK_WEBHOOK_SECRET_PROD` set in Secret Manager
- [ ] `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` switched to production key
- [ ] `CLERK_SECRET_KEY` switched to production key
- [ ] `NEXT_PUBLIC_CLERK_DOMAIN` set to production Clerk domain
- [ ] Test `user.created` event fires and links user in Supabase

## Telegram Alerting

- [ ] `TELEGRAM_BOT_TOKEN` set to production bot token in Secret Manager
- [ ] `TELEGRAM_CHAT_ID` set to production ops channel
- [ ] `TELEGRAM_ALERTING_ENABLED=1` in production environment
- [ ] Verify alert delivery: trigger a test webhook failure and confirm message arrives

## Infrastructure

- [ ] Cloud Run services redeployed with updated Secret Manager references
- [ ] Terraform apply completed for new secrets (`stripe-*`, `telegram-*`)
- [ ] Health check endpoint returning 200 on all services
- [ ] Cloud Run min-instances set appropriately for production load

## Post-Cutover Verification

- [ ] Process one real invoice end-to-end (upload → OCR → extract → review → approve)
- [ ] Verify Stripe test clock / subscription creation works with live keys
- [ ] Confirm webhook delivery succeeds in Stripe Dashboard logs
- [ ] Confirm Clerk user creation syncs to Supabase via production webhook
- [ ] Monitor Telegram ops channel for 24h — no spurious alerts
- [ ] Remove or rotate any test-mode secrets from Secret Manager

## Rollback Plan

If issues are found after cutover:

1. Revert `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` to test keys in Secret Manager
2. Revert `CLERK_SECRET_KEY` and Clerk publishable key to dev keys
3. Set `TELEGRAM_ALERTING_ENABLED=0` if alerts are flooding
4. Redeploy Cloud Run services to pick up reverted secrets
5. Investigate in test mode, fix, and re-attempt cutover
