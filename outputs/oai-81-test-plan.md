# OAI-81 Test Plan: Single-Location Demo Sign-Up Flow

**Epic:** OAI-81 — Single-Location Demo Sign-Up Flow
**Created:** 2026-03-07
**Status:** Draft — must be approved before Clerk/Stripe webhook code ships
**Hard deadline:** March 20, 2026

---

## Overview

This test plan covers all 6 sub-tasks of the Single-Location Demo Sign-Up Flow epic.
It defines unit, integration, and load tests to validate the full user journey from
sign-up through demo limits to paid upgrade via Stripe.

**Highest-severity risk:** Race condition on concurrent usage count increments.
The concurrent load test design (Section 7) must be locked before OAI-89 code ships.

---

## Sub-Task 1: OAI-89 — Data Model + Migrations

### 1.1 Migration Tests

| ID | Test | Type | Priority |
|----|------|------|----------|
| M-1 | Migration runs on fresh DB (no existing data) | Integration | P0 |
| M-2 | Migration runs on existing DB with orgs/users already present | Integration | P0 |
| M-3 | Down migration rolls back cleanly | Integration | P1 |
| M-4 | `organizations.plan` defaults to `'demo'` for new rows | Unit | P0 |
| M-5 | `organizations.plan` CHECK constraint rejects invalid values (e.g. `'free'`, `''`) | Unit | P0 |
| M-6 | Stripe fields (`stripe_customer_id`, `stripe_subscription_id`, `stripe_subscription_status`) accept NULL | Unit | P1 |
| M-7 | `invoice_count` and `master_export_count` default to 0 | Unit | P0 |
| M-8 | Existing orgs get `plan = 'demo'` after migration (or NULL, per implementation) | Integration | P0 |

### 1.2 Repository Layer Tests

| ID | Test | Type | Priority |
|----|------|------|----------|
| R-1 | `get_org_by_id` returns new plan/Stripe/usage fields | Unit | P0 |
| R-2 | `update_org_plan(org_id, 'paid')` persists correctly | Unit | P0 |
| R-3 | `increment_invoice_count(org_id)` atomically increments `invoice_count` | Unit | P0 |
| R-4 | `increment_export_count(org_id)` atomically increments `master_export_count` | Unit | P0 |
| R-5 | `update_stripe_fields(org_id, customer_id, subscription_id, status)` persists | Unit | P1 |
| R-6 | Repository reads/writes respect RLS (org_id scoping) | Integration | P0 |

### 1.3 Fixtures Required

- `demo_org`: Organization with `plan='demo'`, `invoice_count=0`, `master_export_count=0`
- `paid_org`: Organization with `plan='paid'`, Stripe fields populated
- `demo_org_at_limit`: Organization with `plan='demo'`, `invoice_count=10`, `master_export_count=10`

---

## Sub-Task 2: OAI-90 — Clerk Webhook Handler (Org/Location Creation)

### 2.1 Webhook Verification Tests

| ID | Test | Type | Priority |
|----|------|------|----------|
| CW-1 | Valid Clerk `user.created` webhook with correct signature → 200 | Unit | P0 |
| CW-2 | Invalid signature → 400 | Unit | P0 |
| CW-3 | Missing signing secret env var → 400 | Unit | P1 |
| CW-4 | Expired webhook timestamp → 400 | Unit | P1 |

### 2.2 Org/Location Provisioning Tests

| ID | Test | Type | Priority |
|----|------|------|----------|
| CW-5 | `user.created` for new user → creates org with `plan='demo'` + location | Unit | P0 |
| CW-6 | `user.created` → org has `invoice_count=0`, `master_export_count=0` | Unit | P0 |
| CW-7 | `user.created` → user linked to new org with correct `clerk_dev_id`/`clerk_prod_id` | Unit | P0 |
| CW-8 | `user.created` with pre-existing email (invite flow) → links Clerk ID, does NOT create new org | Unit | P0 |
| CW-9 | `user.created` with missing email → logged warning, no crash, returns 200 | Unit | P1 |
| CW-10 | `user.created` duplicate delivery (idempotency) → no duplicate org created | Unit | P0 |
| CW-11 | `user.updated` → updates user fields, does NOT modify org | Unit | P1 |
| CW-12 | `user.deleted` → deactivates user, does NOT delete org | Unit | P1 |
| CW-13 | Unhandled event type → 200 (acknowledged, no side effects) | Unit | P1 |

### 2.3 Fixtures Required

- `clerk_user_created_payload`: Valid Clerk `user.created` webhook body
- `clerk_webhook_headers`: Valid Svix signature headers for test payloads
- `clerk_user_updated_payload`, `clerk_user_deleted_payload`: For other event types

---

## Sub-Task 3: OAI-91 — Stripe Integration (Checkout, Webhooks, Plan Upgrade)

### 3.1 Checkout Session Tests

| ID | Test | Type | Priority |
|----|------|------|----------|
| SC-1 | `POST /api/billing/create-checkout-session` → returns Stripe Checkout URL | Unit | P0 |
| SC-2 | Checkout session includes correct `success_url` and `cancel_url` | Unit | P0 |
| SC-3 | Checkout session creates Stripe Customer if org has no `stripe_customer_id` | Unit | P0 |
| SC-4 | Checkout session reuses existing `stripe_customer_id` if present | Unit | P1 |
| SC-5 | Unauthenticated request → 401 | Unit | P0 |
| SC-6 | Paid org requesting checkout → 400 (already subscribed) | Unit | P1 |

### 3.2 Stripe Webhook Tests

| ID | Test | Type | Priority |
|----|------|------|----------|
| SW-1 | `checkout.session.completed` → org plan set to `'paid'` | Unit | P0 |
| SW-2 | `checkout.session.completed` → Stripe customer/subscription IDs stored on org | Unit | P0 |
| SW-3 | `customer.subscription.updated` (status `active`) → org remains `'paid'` | Unit | P0 |
| SW-4 | `customer.subscription.updated` (status `past_due`) → org remains `'paid'` (grace) | Unit | P1 |
| SW-5 | `customer.subscription.deleted` → org plan reverted to `'demo'` | Unit | P0 |
| SW-6 | Invalid Stripe signature → 400 | Unit | P0 |
| SW-7 | Unknown event type → 200 (acknowledged) | Unit | P1 |
| SW-8 | Duplicate webhook delivery (idempotency) → no double state change | Unit | P0 |
| SW-9 | Webhook for unknown org (no matching `stripe_customer_id`) → logged, 200 | Unit | P1 |

### 3.3 Demo Limit Enforcement Tests

| ID | Test | Type | Priority |
|----|------|------|----------|
| DL-1 | Demo org with `invoice_count < 10` → upload allowed | Unit | P0 |
| DL-2 | Demo org with `invoice_count = 10` → upload blocked with 403 + limit message | Unit | P0 |
| DL-3 | Demo org with `master_export_count < 10` → export allowed | Unit | P0 |
| DL-4 | Demo org with `master_export_count = 10` → export blocked with 403 + limit message | Unit | P0 |
| DL-5 | Paid org → no limit enforcement regardless of counts | Unit | P0 |
| DL-6 | Batch upload of 5 files when org has `invoice_count=8` → first 2 succeed, last 3 blocked | Unit | P0 |
| DL-7 | **Concurrent upload race condition** → see Section 7 (load test) | Load | P0 |

### 3.4 Fixtures Required

- `stripe_checkout_completed_payload`: Valid Stripe `checkout.session.completed` event
- `stripe_subscription_updated_payload`: Valid `customer.subscription.updated` event
- `stripe_subscription_deleted_payload`: Valid `customer.subscription.deleted` event
- `stripe_webhook_signature`: Valid Stripe-Signature header generator
- `mock_stripe_client`: Mocked Stripe SDK client

---

## Sub-Task 4: OAI-92 — Usage API + Limit UI

### 4.1 Usage API Tests

| ID | Test | Type | Priority |
|----|------|------|----------|
| UA-1 | `GET /api/me/usage` for demo org → returns `plan`, counts, limits (10/10) | Unit | P0 |
| UA-2 | `GET /api/me/usage` for paid org → returns `plan='paid'`, counts, no limits | Unit | P0 |
| UA-3 | Usage counts increment after successful upload | Integration | P0 |
| UA-4 | Usage counts increment after successful export | Integration | P0 |
| UA-5 | Unauthenticated request → 401 | Unit | P0 |
| UA-6 | Usage API returns correct counts after org transitions demo → paid | Integration | P1 |

### 4.2 Limit UI Component Tests (Frontend)

| ID | Test | Type | Priority |
|----|------|------|----------|
| UL-1 | Dashboard shows "Invoices: X / 10" for demo users | Component | P0 |
| UL-2 | Dashboard hides usage indicators for paid users | Component | P0 |
| UL-3 | Limit modal renders with correct copy when limit reached | Component | P0 |
| UL-4 | "Sign me up" button navigates to `/settings/billing` | Component | P0 |
| UL-5 | "Not right now" button dismisses modal | Component | P1 |
| UL-6 | Upload button disabled when at invoice limit (demo) | Component | P0 |
| UL-7 | Export button disabled when at export limit (demo) | Component | P0 |

---

## Sub-Task 5: OAI-93 — Billing + Account Details Settings Pages

### 5.1 Billing Page Tests

| ID | Test | Type | Priority |
|----|------|------|----------|
| BP-1 | Billing page renders "Add payment" / "Upgrade" for demo users | Component | P0 |
| BP-2 | Billing page renders current plan info for paid users | Component | P0 |
| BP-3 | "Upgrade" button calls `POST /api/billing/create-checkout-session` | Component | P0 |
| BP-4 | `?success=1` query param triggers confirmation modal | Component | P0 |
| BP-5 | Confirmation modal displays correct plan details | Component | P1 |
| BP-6 | Billing page in settings nav between General and Security | Component | P1 |

### 5.2 Account Details Page Tests

| ID | Test | Type | Priority |
|----|------|------|----------|
| AD-1 | Account Details shows "Free demo" + "Upgrade" for demo users | Component | P0 |
| AD-2 | Account Details shows plan name, amount, renewal date for paid users | Component | P0 |
| AD-3 | "Update payment method" button functions (redirects to Stripe portal) | Component | P1 |
| AD-4 | "Cancel subscription" shows confirmation dialog | Component | P0 |
| AD-5 | Cancel confirmation → calls cancel API → updates UI to demo state | Component | P0 |
| AD-6 | Account Details in settings nav below Security | Component | P1 |

### 5.3 Settings Nav Tests

| ID | Test | Type | Priority |
|----|------|------|----------|
| SN-1 | Settings sidebar includes Billing and Account Details links | Component | P0 |
| SN-2 | Active page highlighted correctly in sidebar | Component | P1 |
| SN-3 | Clerk UserButton dropdown includes Billing and Account Details | Component | P1 |

---

## Sub-Task 6: OAI-94 — Landing CTA Change

### 6.1 CTA Tests

| ID | Test | Type | Priority |
|----|------|------|----------|
| LC-1 | Primary CTA reads "Start free demo" | Component | P0 |
| LC-2 | Primary CTA links to `app.invoiceoasis.com/sign-in?ref=demo` | Component | P0 |
| LC-3 | "Book a Demo" retained as secondary CTA | Component | P0 |
| LC-4 | `?ref=demo` query param present in sign-in URL | Component | P0 |
| LC-5 | No broken links across landing page | Integration | P1 |
| LC-6 | Landing page renders without layout regressions | Visual | P1 |

---

## Section 7: Concurrent Usage Count Load Test (CRITICAL)

### 7.1 Problem Statement

The highest-severity defect risk in OAI-81 is a **race condition on usage count
increments**. When multiple upload or export requests arrive simultaneously for
the same demo org, naive `SELECT count + UPDATE count+1` patterns allow the
counter to drift, potentially letting demo users exceed the 10-invoice or
10-export limit.

### 7.2 Required Mitigation

The `increment_invoice_count` and `increment_export_count` operations MUST use
**atomic SQL** — one of:

1. `UPDATE organizations SET invoice_count = invoice_count + 1 WHERE id = $1 AND invoice_count < 10 RETURNING invoice_count` (atomic increment with guard)
2. `SELECT ... FOR UPDATE` row lock before increment
3. Advisory lock on org_id

Option 1 is recommended: single atomic statement, no explicit lock management,
and the `RETURNING` clause confirms whether the increment succeeded (count < 10)
or was rejected (count already at limit).

### 7.3 Test Design: `test_concurrent_usage_count`

```
Test: 20 concurrent upload requests for a demo org with invoice_count=0
Expected: Exactly 10 succeed, exactly 10 are rejected with 403
Invariant: Final invoice_count == 10 (never 11+)
```

**Implementation approach (pytest + asyncio):**

```python
@pytest.mark.asyncio
async def test_concurrent_invoice_uploads_respect_demo_limit(
    demo_org_factory,
    mock_gcs,
    mock_pubsub,
    db_session,
):
    """
    Race condition test: 20 concurrent uploads against a fresh demo org.
    Exactly 10 must succeed; the org's invoice_count must never exceed 10.
    """
    org = await demo_org_factory()  # plan='demo', invoice_count=0

    async def attempt_upload(i: int) -> int:
        """Simulate a single upload request; return HTTP status."""
        # Calls the upload endpoint (or the limit-check + increment function directly)
        ...

    tasks = [attempt_upload(i) for i in range(20)]
    results = await asyncio.gather(*tasks)

    successes = [r for r in results if r == 201]
    rejections = [r for r in results if r == 403]

    assert len(successes) == 10, f"Expected 10 successes, got {len(successes)}"
    assert len(rejections) == 10, f"Expected 10 rejections, got {len(rejections)}"

    # Verify DB invariant
    org_row = await db_session.fetchrow(
        "SELECT invoice_count FROM organizations WHERE id = $1", org["id"]
    )
    assert org_row["invoice_count"] == 10
```

### 7.4 Variant Tests

| ID | Test | Concurrency | Start Count | Expected |
|----|------|-------------|-------------|----------|
| CC-1 | 20 concurrent uploads, org at count=0 | 20 | 0 | 10 pass, 10 fail, final=10 |
| CC-2 | 20 concurrent uploads, org at count=8 | 20 | 8 | 2 pass, 18 fail, final=10 |
| CC-3 | 20 concurrent exports, org at count=0 | 20 | 0 | 10 pass, 10 fail, final=10 |
| CC-4 | Mixed uploads + exports concurrently | 20 | 0/0 | Each capped at 10 independently |
| CC-5 | Paid org, 20 concurrent uploads | 20 | any | All 20 pass (no limit) |
| CC-6 | Single upload after exactly 10 | 1 | 10 | Blocked with 403 |

### 7.5 Test Environment

- **Unit-level:** Mock the DB with an in-memory counter + `asyncio.Lock` to
  simulate atomic SQL. Validates the application-layer logic.
- **Integration-level:** Against a real Supabase/Postgres instance (test schema).
  Validates that the actual SQL is atomic. This is the authoritative test.

### 7.6 Acceptance Criteria for Concurrent Test

- [ ] Test CC-1 passes 100/100 runs (no flakes)
- [ ] Test CC-2 passes 100/100 runs
- [ ] Final `invoice_count` in DB never exceeds 10 for demo orgs
- [ ] No deadlocks observed under 20-connection concurrency
- [ ] P95 latency for limit-check + increment < 50ms

---

## E2E Flow Tests (Cross-Sub-Task)

These tests validate the complete user journey across multiple sub-tasks:

| ID | Test | Sub-Tasks | Priority |
|----|------|-----------|----------|
| E2E-1 | Landing "Start free demo" → Clerk sign-up → org created with `demo` plan | 94, 90, 89 | P0 |
| E2E-2 | Demo user uploads 10 invoices → 11th blocked → limit modal shown | 90, 91, 92 | P0 |
| E2E-3 | Demo user exports 10 times → 11th blocked → limit modal shown | 91, 92 | P0 |
| E2E-4 | Limit modal "Sign me up" → Billing page → Stripe Checkout → paid upgrade | 92, 93, 91 | P0 |
| E2E-5 | Post-upgrade: upload/export limits removed | 91 | P0 |
| E2E-6 | Subscription cancelled via Stripe → plan reverts to demo | 91, 93 | P0 |
| E2E-7 | Paid user Account Details shows renewal date, cancel works | 93 | P1 |

---

## Test Execution Plan

### Phase 1: Pre-code (NOW — before OAI-89 ships)
- [x] Test plan document written
- [x] Pytest fixtures for Stripe/Clerk webhook mocking built
- [x] Concurrent usage count test design locked

### Phase 2: During OAI-89 (Data Model)
- [ ] Run M-1 through M-8 against migration
- [ ] Run R-1 through R-6 against repository layer
- [ ] Run CC-1 through CC-6 against atomic increment SQL

### Phase 3: During OAI-90 + OAI-91 (Webhooks)
- [ ] Run CW-1 through CW-13 against Clerk handler
- [ ] Run SC-1 through SC-6 against Checkout endpoint
- [ ] Run SW-1 through SW-9 against Stripe webhook handler
- [ ] Run DL-1 through DL-7 against limit enforcement

### Phase 4: During OAI-92 + OAI-93 + OAI-94 (Frontend)
- [ ] Run UA-1 through UA-6 against usage API
- [ ] Run UL-1 through UL-7 against limit UI components
- [ ] Run BP-1 through BP-6, AD-1 through AD-6, SN-1 through SN-3
- [ ] Run LC-1 through LC-6 against landing page

### Phase 5: Integration
- [ ] Run E2E-1 through E2E-7 in staging environment
- [ ] Stripe CLI webhook testing in staging
- [ ] Concurrency test against real Postgres (CC-1, CC-2)

---

## Pytest Fixture Files

| File | Purpose |
|------|---------|
| `workers/tests/conftest_billing.py` | Stripe/Clerk webhook fixtures, billing data factories |
| `workers/tests/unit/test_concurrent_usage.py` | Concurrent usage count test implementation |

---

## Risk Register

| Risk | Severity | Mitigation |
|------|----------|------------|
| Race condition on usage counts | **Critical** | Atomic SQL (Section 7.2), load test CC-1..CC-6 |
| Stripe webhook replay/duplicate | High | Idempotency check (SW-8), event ID dedup |
| Clerk webhook creates duplicate orgs | High | Idempotency check (CW-10), email uniqueness |
| Plan transition during active upload batch | Medium | Check plan at upload time, not just at page load |
| Stripe webhook arrives before Checkout redirect completes | Medium | Handle `?success=1` gracefully even if webhook hasn't fired yet |
