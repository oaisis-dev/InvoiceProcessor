# Engineering Onboarding Guide

**Last updated:** March 11, 2026  
**Audience:** Engineers joining InvoiceProcessor / Invoice Oasis  
**Purpose:** Give a new engineer one practical document for access, setup, workflow, delivery expectations, and the fastest path to productive contribution.

## 1. What This Project Is

- Product brand: **Invoice Oasis**
- Main codebase: **InvoiceProcessor**
- Core use case: ingest invoices from upload or email, extract structured data, review/correct it, then export or sync it
- Current stack: **Next.js frontend + Clerk auth + Supabase + Python workers on GCP**
- Current business goal: move from MVP/demo state to a scalable, sellable SaaS

Important context for new engineers:

- Current runtime truth is **Clerk + Supabase**
- Product direction is moving toward **self-serve signup + free tier + paid upgrade**
- Some environments and code paths still reflect older **pre-provisioned / invite-only** assumptions
- When code, docs, and old assumptions disagree, trust this order:
  1. code in the repo
  2. active Linear issues
  3. this document
  4. older narrative docs

## 2. First 24 Hours Checklist

Before an engineer starts implementation, make sure all of this is true:

- GitHub access granted
- Linear access granted
- Supabase access granted
- Clerk access granted
- GCP access granted
- Vercel access granted
- Access path for secrets/API keys confirmed
- Local `frontend/` runs
- Local `worker-invoice-processor/` and `worker-email-intake/` tests run
- Engineer has read:
  - `AGENTS.md`
  - `docs/PRD.md`
  - `docs/api-contracts.md`
  - `docs/agent-workflow-runbook.md`
  - `docs/provisioning-runbook.md`
  - `docs/permissions-matrix.md`
  - `frontend/README.md`
- Engineer has at least one clearly specified Linear issue with:
  - scope
  - acceptance criteria
  - test commands
  - required docs updates

## 3. Platforms and Access

These are the main platforms an engineer may need.

### 3.1 GitHub

Use for:

- source control
- pull requests
- CI visibility
- related repos such as landing/marketing if applicable

Minimum access:

- this repo
- any landing-page repo used for `invoiceoasis.com`

### 3.2 Linear

Use for:

- issue intake
- scope definition
- progress tracking
- blockers
- evidence comments before handoff

Minimum access:

- team: `OAISIS`
- project: `Invoice Intelligence`

### 3.3 Supabase

Use for:

- Postgres database
- RLS policies
- storage-backed app data
- schema/migration verification

Minimum access:

- dev
- beta/staging
- production

### 3.4 Clerk

Use for:

- sign-in/sign-up
- auth configuration
- webhook events
- environment-specific auth behavior
- branded auth screens

Minimum access:

- local/dev
- beta/staging
- production

### 3.5 Google Cloud Platform

Use for:

- worker deployment
- Pub/Sub
- Cloud Run
- Cloud Scheduler
- GCS
- Vision / Gemini-related runtime configuration
- service accounts and secrets

Minimum access:

- Cloud Run
- Pub/Sub
- Cloud Scheduler
- GCS
- Secret/config owner identified if direct access is restricted

### 3.6 Vercel

Use for:

- frontend deploys
- preview deploys
- environment variables

### 3.7 Domains / DNS

Use for:

- production routing
- auth callback domains
- app/API separation

Important domains:

- `invoiceoasis.com`
- `app.invoiceoasis.com`
- `api.invoiceoasis.com`
- any remaining `open-oasis.com` dependencies still in use

### 3.8 Stripe

Use for:

- pricing
- checkout
- billing webhooks
- subscription state

Needed for engineers touching:

- free-tier enforcement
- paid plan upgrade flow
- billing/account pages

### 3.9 Email / Inbound Inbox Infrastructure

Use for:

- email ingestion worker testing
- IMAP/SMTP validation
- inbox-level troubleshooting

Needed for engineers touching:

- email intake settings
- worker polling
- connection diagnostics

## 4. API Keys, Secrets, and Environment Values

Engineers will need a secure way to get environment values. Do **not** commit secrets.

Before work starts, the engineering lead or platform owner should tell each engineer:

- which password manager or secret store is the source of truth
- who can grant access to dev, staging, and production secrets
- which environments they are allowed to use
- whether they should receive raw values, a shared `.env` handoff, or platform-level access

### 4.1 Frontend env values

See [frontend/.env.local.example](/Users/yawbt/.codex/worktrees/6efd/InvoiceProcessor/frontend/.env.local.example)

Expected values include:

- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`
- `CLERK_SECRET_KEY`
- `CLERK_WEBHOOK_SIGNING_SECRET_DEV`
- `CLERK_WEBHOOK_SECRET_PROD`
- `CLERK_WEBHOOK_SIGNING_SECRET_PROD`
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `NEXT_PUBLIC_API_URL`
- `GCP_PROJECT_ID`
- `GCS_BUCKET_NAME`
- `PUBSUB_TOPIC`
- `GOOGLE_APPLICATION_CREDENTIALS` if used locally

### 4.2 Worker env values

See `worker-invoice-processor/.env.example` and `worker-email-intake/.env.example`

Expected values include:

- Supabase connection values
- GCP project and bucket values
- Pub/Sub configuration
- Gemini / OCR-related config
- IMAP / SMTP credentials
- email intake scope/config values

### 4.3 Operational rule

Every engineer should know:

- who distributes secrets
- which secrets are per-environment
- where rotation ownership lives
- which values are safe for local-only testing versus shared environments

If that is not defined yet, fix that before assigning production-impacting work.

## 5. Where to Start in the Repo

### 5.1 Read these docs first

1. `AGENTS.md`
2. `docs/PRD.md`
3. `docs/api-contracts.md`
4. `docs/agent-workflow-runbook.md`
5. `docs/EXECUTION_PLAYBOOK.md`
6. `docs/provisioning-runbook.md`
7. `docs/permissions-matrix.md`
8. `frontend/README.md`

### 5.2 Code entry points

Frontend:

- `frontend/src/app/`
- `frontend/src/app/api/`
- `frontend/src/app/api/webhooks/clerk/route.ts`
- `frontend/src/lib/authz.ts`

Workers:

- `worker-invoice-processor/src/main.py`
- `worker-email-intake/src/main.py`
- `worker-invoice-processor/src/pipeline/orchestrator.py`
- `worker-invoice-processor/src/pipeline/steps/`

Database:

- `db/migrations/0001_mvp_baseline.up.sql`
- `db/migrations/0009_location_inbox_and_guardrails.up.sql`
- `db/migrations/0010_clerk_multi_env_identity.up.sql`
- `db/README.md`

### 5.3 Local setup commands

Frontend:

```bash
cd frontend
npm ci
npm run dev
```

Workers:

```bash
cd workers
python3 -m pip install --upgrade pip
pip install -r requirements.txt
python3 -m pytest tests/ -v --tb=short
```

## 6. Current Product and Environment Reality

New engineers need these realities up front:

- The project is in transition from **MVP guardrails** to **sellable SaaS**
- Some docs and code still assume **pre-provisioned access**
- The intended product path now includes:
  - self-serve signup
  - free-tier/demo usage
  - paid upgrade
  - org/location-aware workflows
- The current webhook and some runtime paths are not yet fully aligned with that target state

This means onboarding engineers should not infer product truth from one old doc or one old issue. They should work from:

- active implementation in repo
- current Linear scope
- explicit owner clarification when needed

## 7. How We Accelerate Development With Claude, Codex, and AI Coding Tools

We use AI coding tools to increase throughput, reduce ambiguity, and tighten feedback loops. They are not a replacement for engineering judgment.

### 7.1 Main tools

- **Claude**: useful for product reasoning, specification help, architecture synthesis, writing/reworking docs, and preparing implementation breakdowns
- **Codex**: useful for direct repo work, code changes, tests, issue execution, and concrete implementation follow-through
- **Cursor / editor-native copilots**: useful for small inline edits, local iteration, and fast mechanical refactors when scope is already clear
- **Linear + AI-assisted execution**: issues should be written so an engineer or agent can pick them up with minimal hidden context

### 7.2 Best use cases

Use AI tools for:

- summarizing complex code paths
- generating first-pass implementation plans
- creating or tightening Linear issue scope
- writing tests around existing behavior
- drafting docs and migration notes
- reducing repetitive boilerplate work
- accelerating refactors once the target behavior is clear

Do not use AI tools as a substitute for:

- verifying behavior in code
- running tests
- checking production-impacting assumptions
- reviewing migrations and auth/security changes carefully

### 7.3 Team expectations for AI-assisted development

- Engineers are expected to use AI tools pragmatically, not blindly
- Output must still meet repo standards in `AGENTS.md`
- Every meaningful change still requires:
  - tests
  - docs updates when needed
  - a reviewer
  - Linear evidence comments

### 7.4 Prompting guidance for this repo

When using Claude or Codex on this project, give the tool:

- the exact Linear issue
- the relevant files
- the acceptance criteria
- the required test commands
- the required docs updates
- the environment scope: local, beta, or production

The better the issue and prompt, the better the output.

### 7.5 Non-negotiable AI-tooling rules

- never merge code that was not read and understood by a human engineer
- never trust generated DB, auth, billing, or security changes without direct verification
- never skip tests because an AI tool "looked correct"
- treat AI output as a strong first draft or acceleration layer, not final truth

## 8. Engineering Workflow

### 8.1 Pick up work from Linear

Before starting implementation:

- read the issue fully
- confirm it is `agent:ready` if using agent-style execution
- confirm acceptance criteria are specific
- confirm required tests are listed
- confirm required docs updates are listed

If the issue is too broad or ambiguous, tighten it before coding.

### 8.2 Implement in the repo

Expected flow:

1. understand current behavior from code
2. make the smallest correct change
3. add or update tests
4. run required checks
5. update docs if the issue requires it
6. prepare review-ready diff

### 8.3 Update Linear while working

Engineers should keep Linear current:

- move issue state as work progresses
- leave a blocker comment when blocked
- leave an evidence comment when ready for review

Evidence comments should include:

- what changed
- exact tests run
- docs updated
- residual risks or known follow-ups

## 9. Code Review and Merge Expectations

### 9.1 Minimum review rule

No meaningful code should be merged without:

- **at least one reviewer**

### 9.2 Preferred review package

Ideally every UI-facing PR also includes:

- screenshots
- short screen recordings or GIFs for interaction-heavy work
- notes on empty/error/loading states if relevant

This is especially important for:

- auth
- onboarding
- settings
- billing
- invoice review/detail pages
- email-intake UX

### 9.3 What reviewers should expect

A PR should normally include:

- a clear summary
- linked Linear issue
- tests run
- screenshots for UI changes where practical
- docs updates if required by the issue

### 9.4 Review checklist before merge

- one reviewer approved
- required tests passed
- screenshots included for UI work when useful
- no unresolved blockers in Linear
- evidence comment added to the issue
- follow-up work called out explicitly instead of hidden

## 10. Quality Gates

### 10.1 Frontend

From `frontend/`:

```bash
npm test
npm run lint
npx tsc --noEmit
npm run build
```

### 10.2 Workers

From `worker-invoice-processor/`:

```bash
ruff check src/ tests/
mypy src/
python3 -m pytest tests/ -v --tb=short
```

### 10.3 Rule

Do not mark work ready for review without proving it works at the level the issue requires.

## 11. Project Management Expectations

### 11.1 Linear is the source of execution truth

Engineers should use Linear to track:

- what they are working on
- blockers
- state transitions
- next steps
- evidence before handoff

Minimum expectation:

- move the issue to the correct state when work actually starts
- add a blocker comment the same day if work is stuck
- add an evidence comment before requesting review
- leave explicit next steps if the work is only partially complete

### 11.2 Every issue should answer these questions

- What exactly is changing?
- How do we know it is done?
- What tests must run?
- What docs must be updated?
- What remains risky afterward?

### 11.3 If an engineer finds a missing task

If code reality reveals a gap that is not represented in Linear:

- create or request a new issue
- keep scope atomic
- include acceptance criteria
- include required checks
- include required docs updates

This project already has several examples of this pattern in newer issues and should keep doing it.

## 12. Recommended Onboarding Flow for a New Engineer

### Day 1

- get all access
- pull repo
- install frontend and workers
- read core docs
- walk the app locally
- review assigned issue(s)

### Day 2

- trace one real end-to-end code path relevant to assigned work
- confirm environment assumptions
- confirm issue scope and tests
- start implementation or first debugging pass

### First week

- ship one bounded issue
- leave a full evidence comment in Linear
- complete one reviewed PR
- learn the environment boundaries: local vs beta vs prod

## 13. Recommended Starting Tracks

### Platform / environment

Best for engineers comfortable with infra, auth, CI, deployment:

- Supabase/Clerk environment setup
- GCP deployment
- CI hardening
- release readiness

### Backend / workers

Best for engineers comfortable with pipelines, DB, extraction, ingestion:

- worker runtime
- ingestion
- provisioning backend
- notification runtime
- extraction-field backend

### Frontend / product UX

Best for engineers comfortable with React, workflows, and UI polish:

- onboarding
- settings
- auth UX
- billing/account pages
- review UX
- screenshots and interaction polish

## 14. Known Owner Questions That Should Be Answered Early

Every engineer should know who to ask about:

- Supabase ownership
- Clerk ownership
- GCP ownership
- Vercel ownership
- DNS/domain ownership
- Stripe ownership
- email infrastructure ownership
- brand/design assets
- sample invoices / test data

If this ownership is not clear, onboarding will slow down immediately.

## 15. Bottom Line

An engineer is fully onboarded when they can do all of the following without extra clarification:

- access the platforms they need
- retrieve the right secrets safely
- run the repo locally
- understand current product direction
- pick up a scoped Linear issue
- use Claude/Codex productively
- ship code with tests
- request review with at least one reviewer
- include screenshots for UI changes where appropriate
- update Linear with evidence and next steps

If any of those are missing, the engineer is not fully onboarded yet.
