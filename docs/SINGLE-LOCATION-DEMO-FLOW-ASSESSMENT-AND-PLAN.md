# Single-Location Demo Sign-Up: Assessment, UX Flow & Execution Plan

**Document purpose:** Assess the Invoice Intelligence app (InvoiceProcessor repo), optimize the proposed "single location" free-demo UX, and provide a step-by-step execution plan for front-end and back-end engineering.

**Location:** This document lives in the **InvoiceProcessor** repo (`docs/`). Landing page changes (Phase F1) are implemented in the **website-invoice-intelligence** repo.

**References:**
- **Landing:** https://www.invoiceoasis.com (repo: website-invoice-intelligence)
- **App sign-in:** https://accounts.openoaisis.com/sign-in (Clerk) → migrate to invoiceoasis.com
- **App:** https://www.invoice.openoaisis.com (InvoiceProcessor frontend) → migrate to invoiceoasis.com
- **InvoiceProcessor repo:** https://github.com/oaisis-dev/InvoiceProcessor

---

## 1. Current State Assessment

### 1.1 Invoice Intelligence App (InvoiceProcessor)

| Area | Current state |
|------|----------------|
| **Frontend** | Next.js 16 (App Router), React 19, TypeScript. Dashboard with sidebar (Dashboard, Invoices, Upload, Email Inbox, History, Settings). No trial/demo limits enforced in UI or API. |
| **Auth** | Clerk (`@clerk/nextjs`). Sign-in at `/sign-in`, sign-up at `/sign-up`. Middleware protects all non-public routes. No distinction between "demo" and "paid" users. |
| **Settings** | Left nav: General, Vendor Rules, Notifications (disabled), Security (disabled). No Billing, no Profile page, no Account Details (plan/subscription). |
| **Header** | Clerk `UserButton` (avatar) opens Clerk's account menu (Profile, Security via Clerk hosted pages). No custom Billing or Account Details entry. |
| **Upload** | `POST /api/invoices/upload`. Max 20 files per request, 10 MB per file, location-scoped. No per-account or per-location **invoice count** cap (e.g. 10 for demo). |
| **Export** | `POST /api/invoices/export-by-category` (role check: admin/manager). No "master export" count or cap. Per-invoice export exists; no global limit enforced. |
| **Database** | PostgreSQL (Supabase). Core tables: `organizations`, `locations`, `users`, `invoices`, `invoice_line_items`, `vendor_rules`, `processing_jobs`, `audit_logs`, etc. No `subscriptions`, `plans`, or `usage_limits` tables. |
| **Billing / Stripe** | Not implemented. No Stripe SDK, no checkout or customer portal, no webhooks. |
| **Email** | Resend used for contact form (marketing site). No transactional emails for "billing confirmed" or "demo limits reached" from the app. |

### 1.2 Landing Site (website-invoice-intelligence)

| Area | Current state |
|------|----------------|
| **URL** | https://www.invoiceoasis.com (Vercel or GitHub Pages per config). |
| **CTAs** | "Get Started" and "Book a Demo" point to `#cta` (contact modal). No link to app sign-in or "free demo account." |
| **Contact modal** | Form with name, business, email, message, "book a demo" checkbox; submits via mailto or `/api/contact` (Resend). Success: "We'll contact you shortly." No redirect to app. |

### 1.3 Tech Stack Summary (InvoiceProcessor)

| Layer | Technology |
|-------|------------|
| **Frontend** | Next.js 16, React 19, TypeScript, Tailwind CSS 4, Radix UI, Motion, TanStack Table, Sonner, pdfjs-dist/react-pdf, ExcelJS |
| **Auth** | Clerk (Next.js SDK); Clerk hosts sign-in/sign-up and account (Profile/Security) |
| **Database** | Supabase (PostgreSQL, RLS); migrations in `db/migrations/` |
| **Storage / Queue** | GCP: Cloud Storage (invoices), Pub/Sub (processing trigger) |
| **Workers** | Python (FastAPI, GCP Cloud Run): OCR (Vision), LLM (Gemini), pipeline steps |
| **API** | Next.js Route Handlers under `frontend/src/app/api/` (authz via `requireAuthContext`, `assertLocationAccess`, `assertRole`) |

---

## 2. Proposed UX Flow (Summary)

1. User on landing page (invoiceoasis.com) clicks CTA for **free demo account**.
2. User is taken to **app sign-in** (currently accounts.openoaisis.com → to be migrated to invoiceoasis.com subdomain).
3. New user gets **demo account** at app (invoice.openoaisis.com → to be migrated to invoiceoasis.com subdomain).
4. **Demo limits:** 10 invoices total; unlimited reprocess/approve/reject/export/delete per invoice; **10 master exports** total.
5. When a limit is hit → **notification modal**: "Sign me up" (→ billing) or "Not right now" (dismiss).
6. "Sign me up" → **Billing** (Stripe form in account/settings). Add **Billing** in left nav between Profile and Security.
7. After payment → **confirmation modal** + **email confirmation**; then **full access** (limits removed).
8. **Account Details** (new nav item under Security): show plan, amount, renewal date, cancellation.

---

## 3. Optimized UX Flow & Storyboard (Best Practices)

Optimizations applied: clarity of progression, reduced friction, consistent placement of Billing/Account, and clear upgrade path.

### 3.1 Flow Overview

```
Landing (invoiceoasis.com)
    → CTA: "Try free demo" / "Start free demo"
    → Redirect to app sign-in (same brand: app.invoiceoasis.com or demo.invoiceoasis.com)
    → Sign-in / Sign-up (Clerk) → Post-auth redirect to Dashboard
    → On first load (demo user): optional one-time tooltip or banner: "You're on the free demo: 10 invoices, 10 exports."
    → Use app (upload, review, export) with soft limits (counts shown in UI)
    → On limit reached (invoices or exports): modal with clear CTA to upgrade
    → Billing (Stripe Checkout or Elements) → Success → Confirmation modal + email
    → Account Details always visible for plan/amount/renewal/cancel
```

### 3.2 Screen-by-Screen Storyboard

| Step | Screen | Best-practice optimization |
|------|--------|-----------------------------|
| **1** | **Landing** | Single primary CTA for demo: "Start free demo" or "Try free demo" (in addition to "Book a Demo" for sales). CTA links directly to app sign-in URL (e.g. `https://app.invoiceoasis.com/sign-in?utm_source=landing&trial=1`). Optional: brief subtext "No credit card required" to reduce friction. |
| **2** | **Sign-in / Sign-up** | Keep Clerk's flow. Ensure redirect URL after sign-in goes to app dashboard (not back to landing). For new users, consider Clerk sign-up with minimal fields (email + password or OAuth). Preserve `trial=1` or `ref=demo` in URL for analytics and to set "demo" plan server-side on first sync. |
| **3** | **Dashboard (first visit)** | One-time dismissible banner or tooltip: "You're on the free demo. You can upload up to 10 invoices and run 10 master exports. Upgrade anytime for unlimited use." No modal on first load (avoid annoyance). |
| **4** | **Upload / Invoices** | Show usage in UI: e.g. "Invoices: 4 / 10" (demo) or "Invoices: 4" (paid). On upload, if at 10 invoices: block upload and show inline message + "Upgrade to add more" (or open upgrade modal). Same idea for "Master export: 3 / 10" with a clear cap. |
| **5** | **Limit reached (invoices or exports)** | **Modal** (not just toast): title "You've reached the demo limit"; short copy (e.g. "Add more invoices and exports by upgrading"); primary button "Sign me up" → Billing; secondary "Not right now" → dismiss. Do not block closing the modal; allow continued use of existing data (reprocess/approve/export/delete within existing limits). |
| **6** | **Billing** | Dedicated **Billing** page under Settings (left nav: General, Vendor Rules, **Billing**, Notifications, Security, **Account Details**). Billing page: Stripe Elements (or Checkout Session) for card; no extra steps. From limit modal, "Sign me up" deep-links to `/settings/billing` (or opens account modal with Billing selected). Clerk UserButton menu: add custom "Billing" link to `/settings/billing`. |
| **7** | **Post-payment** | **Confirmation modal**: "You're all set. Full access is now active." + optional "View account details." **Email**: send transactional email (e.g. Resend) to user's email: "Payment confirmed – Invoice Intelligence full access enabled." |
| **8** | **Account Details** | New item in Settings left nav (below Security). Page content: current plan name, amount, renewal date, "Update payment method" (→ Billing), "Cancel subscription" (with confirmation). Read-only for demo users: "Free demo" and "Upgrade" CTA. |

### 3.3 Copy & UX Details

- **Terminology:** Use "free demo" consistently (not "trial" and "demo" interchangeably) unless you standardize on "trial."
- **Limits wording:** "10 invoices" and "10 master exports" in one short line; avoid long paragraphs.
- **Upgrade CTA:** Always one primary action: "Sign me up" or "Upgrade" → Billing.
- **Dismiss:** "Not right now" or "Maybe later" so the limit modal is non-blocking.
- **Billing placement:** Billing between Profile (or General) and Security in the **Settings** left column; plus one entry in the **account dropdown** (UserButton) for quick access.

---

## 4. Additional Technical Recommendations

### 4.1 Domain / CNAME Migration (Required for Branding)

- **Current:**  
  - Accounts: `accounts.openoaisis.com`  
  - App: `www.invoice.openoaisis.com` (or `invoice.openoaisis.com`)
- **Target:**  
  - Accounts: `accounts.invoiceoasis.com` (or `login.invoiceoasis.com`)  
  - App: `app.invoiceoasis.com` (or `invoice.invoiceoasis.com`)

**Actions:**

1. In DNS (e.g. GoDaddy): Add CNAMEs (or A records) for:
   - `accounts.invoiceoasis.com` → Clerk's assigned host (or your frontend host that proxies to Clerk).
   - `app.invoiceoasis.com` → Vercel (or current app host).
2. In **Clerk Dashboard:** Add `accounts.invoiceoasis.com` (and `app.invoiceoasis.com`) to allowed origins; set sign-in/sign-up URLs to use `https://accounts.invoiceoasis.com`.
3. In **Vercel (or app host):** Add domain `app.invoiceoasis.com` for the InvoiceProcessor frontend.
4. Update **landing page** (website-invoice-intelligence repo) CTAs from any openoaisis.com app URL to `https://app.invoiceoasis.com` (and sign-in to `https://accounts.invoiceoasis.com/sign-in` or equivalent).
5. Redirect old openoaisis.com app/accounts URLs to the new invoiceoasis.com URLs (301) to preserve links and SEO.

### 4.2 Auth & User Identity

- **Clerk → Supabase users:** Ensure every Clerk user is synced to `users` (and optionally `organizations` / `locations`) via webhook or post-auth hook. For "single location" demo, one org and one location per user (or per demo sign-up) is enough.
- **Plan/tier:** Add a `plan` or `tier` on the **organization** (e.g. `demo` | `paid`) so all APIs can enforce limits by org (and optionally by location).

### 4.3 Billing (Stripe)

- Use **Stripe Checkout Sessions** (hosted) or **Stripe Elements** (embedded) for PCI minimal scope. Prefer Checkout for first ship; move to Elements later if you need in-app custom UI.
- Create a **Stripe Product** (e.g. "Invoice Intelligence – Full access") and **Price** (e.g. $100/month per location). Use **Customers** and **Subscriptions**; store `stripe_customer_id` and `stripe_subscription_id` (and status) in your DB (e.g. `organizations` or new `subscriptions` table).
- **Webhooks:** Handle `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted` to update DB and send confirmation/cancellation emails.

### 4.4 Email

- Use **Resend** (or existing provider) for transactional emails: "Billing confirmed," "Demo limit reached" (optional), "Subscription cancelled."
- Store templates and env vars in one place; use same "From" domain (e.g. `noreply@invoiceoasis.com`) for consistency.

### 4.5 Security & Compliance

- Do not store raw card numbers; Stripe handles all card data.
- Billing page and Stripe redirect URLs must be over HTTPS and use the same domain as the app (e.g. `app.invoiceoasis.com`).
- If you show "Account Details" with renewal date and amount, ensure only the account owner (or org admin) can see them (existing authz is org/location-scoped; extend to "billing viewer" if needed).

### 4.6 Analytics & Conversion

- Add `utm_source`, `utm_medium`, `utm_campaign` (and optional `trial=1`) to the **landing → app sign-in** link to track demo sign-ups from the site.
- Optional: track "limit modal shown," "Sign me up clicked," "Billing completed" in your analytics or product DB for conversion funnel.

---

## 5. Step-by-Step Execution Plan

### Phase A: Backend – Data model & limits

| Step | Task | Owner | Notes |
|------|------|--------|--------|
| A1 | Add migration: `organizations.plan` (e.g. `demo` \| `paid`) and optionally `organizations.stripe_customer_id`, `organizations.stripe_subscription_id`, `organizations.subscription_status`, `organizations.subscription_current_period_end`. | Backend | Default new orgs to `demo`. |
| A2 | Add migration: `usage_counts` or equivalent (e.g. `organizations.demo_invoice_count`, `organizations.demo_export_count`) or a small `usage_events` table to derive counts. Simpler: count rows in `invoices` and use a dedicated "master export" counter (table or column). | Backend | Enforce 10 invoices per org/location for demo; 10 "master exports" per org (or location). |
| A3 | Create RPC or helper: `get_org_plan(org_id)`, `get_demo_usage(org_id)` (invoice count, export count). Use in API handlers to enforce limits. | Backend | Central place for limit logic. |
| A4 | **Upload API:** Before creating an invoice, if plan is `demo`, check invoice count for org/location; if ≥ 10, return 403 with `code: "DEMO_LIMIT_INVOICES"` and a message. | Backend | Frontend can show upgrade modal on this response. |
| A5 | **Export API (master/category export):** Before running, if plan is `demo`, check master-export count; if ≥ 10, return 403 with `code: "DEMO_LIMIT_EXPORTS"`. Increment counter on successful export. | Backend | Same counter for "master export" only; per-invoice export can stay unlimited. |
| A6 | **Clerk webhook or post-auth:** On first sign-in/sign-up, ensure org/location exists and is set to `plan: 'demo'`. | Backend | Single-location: one org, one location per demo user. |

### Phase B: Backend – Billing (Stripe)

| Step | Task | Owner | Notes |
|------|------|--------|--------|
| B1 | Create Stripe Product + Price (e.g. $100/month). Get Product ID and Price ID for env. | Backend/DevOps | |
| B2 | Add env: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID` (and optional `STRIPE_PUBLISHABLE_KEY` for Elements). | Backend | |
| B3 | Implement `POST /api/billing/create-checkout-session`: create Stripe Customer if needed, create Checkout Session with success/cancel URLs (e.g. `app.invoiceoasis.com/settings/billing?success=1`). Return `sessionId` or redirect URL. | Backend | |
| B4 | Implement `POST /api/webhooks/stripe`: verify signature, handle `checkout.session.completed` (set org to `paid`, store subscription id, set period end). Handle `customer.subscription.updated` / `deleted` to keep status in sync. | Backend | Idempotent; use Stripe event id to avoid duplicate processing. |
| B5 | Implement `GET /api/billing/portal` (or similar): create Stripe Customer Portal session for "Update payment" / "Cancel" and return URL. Optional: `GET /api/billing/subscription` returning plan, amount, renewal date, status for Account Details page. | Backend | |

### Phase C: Backend – Email & misc

| Step | Task | Owner | Notes |
|------|------|--------|--------|
| C1 | Add Resend (or existing) integration in app: send "Billing confirmed" email on successful subscription (trigger from webhook or from success redirect). | Backend | Template: subject + body with plan name and support link. |
| C2 | Optional: send "Demo limit reached" email when user hits 10 invoices or 10 exports (in addition to in-app modal). | Backend | Can be Phase 2. |

### Phase D: Frontend – Settings nav & Billing UI

| Step | Task | Owner | Notes |
|------|------|--------|--------|
| D1 | Add **Billing** to Settings left nav (between General and Security). Add **Account Details** below Security. Create routes: `/settings/billing`, `/settings/account-details`. | Frontend | Reuse existing Settings layout and nav component. |
| D2 | **Billing page:** Show "Add payment method" / "Upgrade" button that calls `POST /api/billing/create-checkout-session` and redirects to Stripe Checkout (or open in same tab). On return with `?success=1`, show success state and optionally trigger confirmation modal. | Frontend | No card fields in your app if using Checkout. |
| D3 | **Account Details page:** Fetch `GET /api/billing/subscription` (or equivalent). Display: plan name, amount, renewal date; "Update payment method" (→ Billing or Stripe Portal); "Cancel subscription" with confirmation dialog. For demo users: show "Free demo" and "Upgrade" CTA. | Frontend | |
| D4 | Add "Billing" and "Account details" (or "Account") to Clerk UserButton menu: custom links to `/settings/billing` and `/settings/account-details`. (Clerk supports custom links in the account menu.) | Frontend | So users can open Billing from header without going to Settings first. |

### Phase E: Frontend – Demo limits & modals

| Step | Task | Owner | Notes |
|------|------|--------|--------|
| E1 | Add a small context or API to know current plan and usage (e.g. `GET /api/me/usage` or embed in layout): `plan`, `invoiceCount`, `invoiceLimit`, `exportCount`, `exportLimit`. | Frontend | Use in nav or dashboard for "4 / 10 invoices." |
| E2 | **Dashboard / Upload:** Show "Invoices: X / 10" (demo) or "Invoices: X" (paid). On Upload, if at limit, disable upload and show message + "Upgrade" (or open limit modal). | Frontend | |
| E3 | **History / Export:** Show "Master exports: X / 10" (demo). When user triggers master export and is at limit, show same limit modal instead of sending request. | Frontend | |
| E4 | **Limit-reached modal:** Trigger when upload or export returns 403 with `DEMO_LIMIT_*` or when client-side usage is at cap. Content: title, short copy, "Sign me up" (→ `/settings/billing`), "Not right now" (dismiss). | Frontend | Reusable component; can be triggered from multiple places. |
| E5 | **Post-payment confirmation modal:** On Billing success return (`?success=1`), show modal: "You're all set. Full access is now active." + "View account details" link. Optionally auto-refresh usage so UI shows unlimited. | Frontend | |
| E6 | Optional: first-visit banner for demo users ("You're on the free demo: 10 invoices, 10 exports. Upgrade anytime.") with dismiss. | Frontend | |

### Phase F: Landing page & domains

| Step | Task | Owner | Notes |
|------|------|--------|--------|
| F1 | Add "Start free demo" (or "Try free demo") CTA on landing that links to `https://app.invoiceoasis.com/sign-in?ref=demo` (or accounts.invoiceoasis.com once migrated). Keep "Book a Demo" for contact modal. | Frontend (landing) | **Landing repo (website-invoice-intelligence):** `build/index.html` and any JS. |
| F2 | DNS + Clerk: Add and verify `accounts.invoiceoasis.com` (and `app.invoiceoasis.com`) per §4.1. Update Clerk env and redirect URLs. | DevOps | |
| F3 | Update all app links (landing, emails, docs) from openoaisis.com app/accounts URLs to invoiceoasis.com. Add 301 redirects from old URLs. | Full stack | |

### Phase G: Testing & rollout

| Step | Task | Owner | Notes |
|------|------|--------|--------|
| G1 | E2E: Sign up from landing → sign-in → upload 10 invoices → 11th blocked → upgrade flow (Stripe test mode) → confirm full access. | QA/Frontend | |
| G2 | E2E: Master export 10 times → 11th blocked → upgrade → confirm. | QA/Frontend | |
| G3 | Verify Stripe webhooks in staging (use Stripe CLI or dashboard). Verify confirmation email. | Backend | |
| G4 | Roll out: feature-flag or env to enable limits and Stripe in production; migrate first pilot users to `paid` if needed. | DevOps | |

---

## 6. Summary

- **Current app:** No demo limits, no Stripe, no Billing/Account Details in UI. Auth and core invoice/export flows are in place.
- **Landing:** CTAs go to contact modal only; no direct link to app sign-in for a free demo.
- **Optimized flow:** Single "free demo" CTA → app sign-in → dashboard with clear usage (X/10) → limit modal on cap → Billing (Stripe) → confirmation + email → Account Details for plan/renewal/cancel.
- **Recommendations:** Migrate accounts and app to invoiceoasis.com subdomains; add plan and usage in DB; enforce 10 invoices and 10 master exports for demo; integrate Stripe (Checkout + webhooks); add Billing and Account Details to Settings and to the account menu; send confirmation email; optional "demo limit" and first-visit messaging.
- **Execution:** Backend first (migrations, limits in upload/export, Stripe API + webhooks, email), then frontend (Settings nav, Billing and Account Details pages, usage display, modals, landing CTA), then domain migration and E2E testing.

This plan lives in the **InvoiceProcessor** repo. Backend and frontend work is done in this repo; the landing CTA (Phase F1) is implemented in the **website-invoice-intelligence** repo.
