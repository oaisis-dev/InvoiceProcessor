# Linear Issue Drafts: Onboarding / Roles / Inbox MVP (Phases 1-5)

These issue drafts follow [docs/linear-issue-template.md](/D:/repos/invoice_intelligence/InvoiceProcessor/docs/linear-issue-template.md) and are ready to paste into Linear.

Recommended assignee for all five items: `Sachin`

---

## Issue 1

### Title
`Define MVP workspace roles and permission contract`

### Suggested Linear Metadata
- Assignee: `Sachin`
- Labels: `agent:ready`, `docs-required`, `track:auth`, `phase:1`

### 1) Context / Problem
- The product requirements have converged on two MVP roles: `Owner` and `Manager`.
- The current implementation uses `admin`, `manager`, and `staff`, with manager/staff behavior still reflecting location-scoped assumptions in parts of the permission model.
- We need a single documented permission contract before changing schema, onboarding, invites, or email connection UX.

Relevant references:
- [docs/PRD.md](/D:/repos/invoice_intelligence/InvoiceProcessor/docs/PRD.md)
- [docs/permissions-matrix.md](/D:/repos/invoice_intelligence/InvoiceProcessor/docs/permissions-matrix.md)
- [frontend/src/lib/authz.ts](/D:/repos/invoice_intelligence/InvoiceProcessor/frontend/src/lib/authz.ts)

### 2) Scope
- In scope:
  - Finalize MVP roles as `Owner` and `Manager`
  - Decide internal-to-UI role mapping for MVP
  - Define exact permissions for invoices, vendor rules, org settings, invites, and email connection actions
  - Define non-negotiable guardrails such as "at least one owner"
- Out of scope:
  - DB migrations
  - UI implementation
  - Invite flow implementation

### 3) Implementation Steps
1. Audit the current codebase and docs for all role and permission touchpoints.
2. Define the MVP role contract:
   - `Owner` = full org control
   - `Manager` = org-wide invoice + vendor rule operator
3. Decide the lowest-risk implementation mapping:
   - keep DB role `admin` but present it as `Owner` in the UI for MVP
   - keep `manager`
   - stop exposing `staff`
4. Document prohibited actions for managers, especially member management and all email connection actions.
5. Update product and engineering docs to reflect the new contract.

### 4) Success Criteria (Acceptance)
- [ ] A single permissions matrix exists for MVP with only `Owner` and `Manager` exposed as product roles.
- [ ] The matrix explicitly states that managers cannot invite users or connect/test/replace/pause/resume/disconnect the org inbox.
- [ ] The matrix explicitly states that managers can manage org-wide invoices and edit vendor rules.
- [ ] The matrix includes "at least one owner must remain" and ownership transfer requirements.

### 5) TDD Plan
1. No runtime code changes expected in this issue.
2. Validate doc consistency against current implementation references.
3. Capture mismatches as follow-on issues instead of broadening scope here.

### 6) Required Tests
### Backend (if touched)
- Not applicable

### Frontend (if touched)
- Not applicable

### Issue-specific tests
- Manual review that all referenced docs and contracts agree

### 7) Documentation Updates (Required)
- [ ] Update [docs/permissions-matrix.md](/D:/repos/invoice_intelligence/InvoiceProcessor/docs/permissions-matrix.md)
- [ ] Update relevant MVP auth/onboarding sections in [docs/PRD.md](/D:/repos/invoice_intelligence/InvoiceProcessor/docs/PRD.md)
- [ ] Add or update a focused implementation note under `docs/plans/` if needed

### 8) Risks / Rollback
- Risks:
  - Future implementation may drift if this contract is not explicit enough
- Rollback plan:
  - Revert doc changes and move issue back to backlog if stakeholder approval changes

### 9) Dependencies
- Blocked by:
  - None
- Blocks:
  - Schema changes
  - Onboarding implementation
  - Invite flow
  - Authz/RLS changes

### 10) Agent Execution Notes
- Recommended labels: `agent:ready`, `docs-required`, `track:auth`, `phase:1`
- Target state flow: `Todo -> In Progress -> In Review -> Done`

---

## Issue 2

### Title
`Add schema foundations for workspace type default location invitations and single inbox constraints`

### Suggested Linear Metadata
- Assignee: `Sachin`
- Labels: `agent:ready`, `tdd`, `docs-required`, `track:db`, `phase:2`

### 1) Context / Problem
- The current schema provisions org + location + user, but it does not support:
  - explicit workspace type (`individual` vs `organization`)
  - explicit default location ownership
  - invitation lifecycle
  - one active inbox per org
  - verification metadata for inbox health UX
- These are required before onboarding and members/email workflows can be implemented safely.

Relevant references:
- [db/migrations/0017_auto_provision_function/up.sql](/D:/repos/invoice_intelligence/InvoiceProcessor/db/migrations/0017_auto_provision_function/up.sql)
- [db/migrations/0016_email_accounts_oauth/up.sql](/D:/repos/invoice_intelligence/InvoiceProcessor/db/migrations/0016_email_accounts_oauth/up.sql)
- [db/migrations/0009_location_inbox_and_guardrails/up.sql](/D:/repos/invoice_intelligence/InvoiceProcessor/db/migrations/0009_location_inbox_and_guardrails/up.sql)

### 2) Scope
- In scope:
  - New migration(s) for workspace metadata
  - New invitation table(s)
  - Default location marker
  - Single active inbox constraint per org
  - Email verification/health fields
  - Backfill strategy for existing data
- Out of scope:
  - Onboarding UI
  - Invite UI
  - OAuth provider implementation

### 3) Implementation Steps
1. Add schema support for workspace type on organizations.
2. Add an explicit default location marker:
   - either `organizations.default_location_id`
   - or `locations.is_default`
   - choose one and document the reason.
3. Add `organization_invitations` with:
   - org_id
   - email
   - role
   - status
   - invite token or token hash
   - inviter user id
   - expiry
   - accepted metadata
4. Extend `email_accounts` with verification and operational status fields.
5. Add a DB-level constraint/index to allow only one active inbox per org.
6. Add data backfill logic for existing orgs and connected inboxes.
7. Add rollback-safe migration docs and update schema documentation.

### 4) Success Criteria (Acceptance)
- [ ] The schema can represent both personal and organizational workspaces without adding a separate non-org data model.
- [ ] Every org can have one explicit default location.
- [ ] Invitations can be created, tracked, revoked, and accepted in the database.
- [ ] The database enforces at most one active inbox per org.
- [ ] Email account rows can store verification status and last verification details.

### 5) TDD Plan
1. Add migration tests or schema assertions where practical.
2. Add unit coverage for repository helpers introduced for invitations or inbox constraints.
3. Validate migration behavior against seeded/existing-style data.
4. Run DB-adjacent test suites plus impacted frontend type checks.

### 6) Required Tests
### Backend (if touched)
- `python -m pytest workers/tests/ -v --tb=short`

### Frontend (if touched)
- `npx tsc --noEmit`

### Issue-specific tests
- Add or update tests covering single-inbox constraint logic
- Add or update tests covering any new repository/query helpers

### 7) Documentation Updates (Required)
- [ ] Update [db/README.md](/D:/repos/invoice_intelligence/InvoiceProcessor/db/README.md)
- [ ] Update [docs/PRD.md](/D:/repos/invoice_intelligence/InvoiceProcessor/docs/PRD.md)
- [ ] Add a focused technical note for the new invitation and inbox schema

### 8) Risks / Rollback
- Risks:
  - Existing tenants may need careful backfill for default location ownership
  - Constraint mistakes could block valid inbox updates
- Rollback plan:
  - Provide matching down migration
  - Back out to previous `email_accounts` behavior if rollout uncovers tenant data inconsistencies

### 9) Dependencies
- Blocked by:
  - Issue 1 permission contract approval
- Blocks:
  - Onboarding flow
  - Invite flow
  - Email connection rewrite

### 10) Agent Execution Notes
- Recommended labels: `agent:ready`, `tdd`, `docs-required`, `track:db`, `phase:2`
- Target state flow: `Todo -> In Progress -> In Review -> Done`

---

## Issue 3

### Title
`Implement first-login onboarding for individual and organization workspace creation`

### Suggested Linear Metadata
- Assignee: `Sachin`
- Labels: `agent:ready`, `tdd`, `docs-required`, `track:onboarding`, `phase:3`

### 1) Context / Problem
- The current first-login experience at `/getting-started` is only a provisioning spinner.
- Auto-provisioning currently derives organization names from email domains and does not support the required product choice between `Individual` and `Organization`.
- We need a real onboarding flow that still uses the existing org + default location model under the hood.

Relevant references:
- [frontend/src/app/(auth)/getting-started/page.tsx](/D:/repos/invoice_intelligence/InvoiceProcessor/frontend/src/app/(auth)/getting-started/page.tsx)
- [frontend/src/app/api/auth/status/route.ts](/D:/repos/invoice_intelligence/InvoiceProcessor/frontend/src/app/api/auth/status/route.ts)
- [frontend/src/lib/provisioning.ts](/D:/repos/invoice_intelligence/InvoiceProcessor/frontend/src/lib/provisioning.ts)

### 2) Scope
- In scope:
  - Replace spinner-only getting-started UX
  - Support `Individual` vs `Organization` first-login choice
  - Ask for organization name or confirm personal workspace name
  - Provision owner + default location atomically
  - Update Clerk metadata and ready-state handling
- Out of scope:
  - Invite acceptance
  - Members UI
  - Email connection setup UI

### 3) Implementation Steps
1. Design the onboarding state machine for new users with no accepted invite.
2. Update provisioning RPC/API so name and workspace type are explicit inputs.
3. Replace derived email-domain organization naming with user-provided naming.
4. Keep the same underlying org + default location creation for both paths.
5. Update Clerk metadata/session refresh handling after provisioning.
6. Add fallback/error states for delayed webhooks and provisioning conflicts.

### 4) Success Criteria (Acceptance)
- [ ] A new self-serve user can choose `Individual` or `Organization` on first login.
- [ ] `Organization` flow asks for org name before provisioning.
- [ ] `Individual` flow confirms or edits a personal workspace name before provisioning.
- [ ] Both paths create exactly one workspace and exactly one default location.
- [ ] The user lands in the app with active access and correct role after onboarding completes.

### 5) TDD Plan
1. Add failing tests for onboarding state handling and provisioning API expectations.
2. Update backend/frontend provisioning logic to pass explicit name/type.
3. Add UI tests for first-login branching and error states.
4. Run auth and onboarding-related test suites.

### 6) Required Tests
### Backend (if touched)
- `python -m pytest workers/tests/ -v --tb=short`

### Frontend (if touched)
- `npm run lint`
- `npx tsc --noEmit`

### Issue-specific tests
- Add tests for `/api/auth/status` provisioning behavior
- Add tests for `/getting-started` branching and completion flow

### 7) Documentation Updates (Required)
- [ ] Update [docs/PRD.md](/D:/repos/invoice_intelligence/InvoiceProcessor/docs/PRD.md)
- [ ] Update [docs/provisioning-runbook.md](/D:/repos/invoice_intelligence/InvoiceProcessor/docs/provisioning-runbook.md)
- [ ] Add a focused onboarding implementation note

### 8) Risks / Rollback
- Risks:
  - Provisioning regressions could block all new signups
  - Webhook and JIT fallback may conflict if not handled idempotently
- Rollback plan:
  - Keep the old provisioning endpoint behavior behind a flag until validated

### 9) Dependencies
- Blocked by:
  - Issue 2 schema changes
- Blocks:
  - Invite-aware onboarding
  - Final self-serve go-live path

### 10) Agent Execution Notes
- Recommended labels: `agent:ready`, `tdd`, `docs-required`, `track:onboarding`, `phase:3`
- Target state flow: `Todo -> In Progress -> In Review -> Done`

---

## Issue 4

### Title
`Implement organization invites and owner-managed member lifecycle`

### Suggested Linear Metadata
- Assignee: `Sachin`
- Labels: `agent:ready`, `tdd`, `docs-required`, `track:members`, `phase:4`

### 1) Context / Problem
- The product requires organizations to invite users into an existing organization.
- Invited users must become org-wide operators who can manage invoices and vendor rules, but cannot invite users themselves.
- There is currently no invitation or member-management flow in the implementation.

Relevant references:
- [frontend/src/app/api/webhooks/clerk/route.ts](/D:/repos/invoice_intelligence/InvoiceProcessor/frontend/src/app/api/webhooks/clerk/route.ts)
- [docs/provisioning-runbook.md](/D:/repos/invoice_intelligence/InvoiceProcessor/docs/provisioning-runbook.md)

### 2) Scope
- In scope:
  - Invitation creation, resend, revoke, accept
  - Owner-managed members page
  - Accept-invite path on sign-in/first login
  - Create invited users as managers by default
  - Owner promotion/demotion guardrails
- Out of scope:
  - SSO/SCIM
  - Bulk member import
  - Multi-org membership

### 3) Implementation Steps
1. Implement invitation APIs and any required repo/helpers.
2. Build owner-only members UI for invite and member management.
3. Add invite-acceptance handling before self-serve org creation during onboarding.
4. Ensure invited users join the existing org instead of receiving a new org.
5. Enforce manager restrictions and "at least one owner remains" rules.
6. Add audit logs for all member lifecycle actions.

### 4) Success Criteria (Acceptance)
- [ ] Owners can invite a user by email and assign the manager role.
- [ ] Invited users join the existing organization on first successful sign-in.
- [ ] Invited users do not create a separate personal or organization workspace during invite acceptance.
- [ ] Owners can resend and revoke pending invites.
- [ ] The last remaining owner cannot be demoted or removed.

### 5) TDD Plan
1. Add failing tests for invitation creation and acceptance.
2. Add tests for onboarding behavior with pending invite state.
3. Add tests for owner guardrails and manager restrictions.
4. Add UI tests for the members settings flow.

### 6) Required Tests
### Backend (if touched)
- `python -m pytest workers/tests/ -v --tb=short`

### Frontend (if touched)
- `npm run lint`
- `npx tsc --noEmit`

### Issue-specific tests
- Add tests for invitation API routes
- Add tests for invite acceptance in auth/onboarding flow
- Add tests for owner guardrails

### 7) Documentation Updates (Required)
- [ ] Update [docs/provisioning-runbook.md](/D:/repos/invoice_intelligence/InvoiceProcessor/docs/provisioning-runbook.md)
- [ ] Update [docs/permissions-matrix.md](/D:/repos/invoice_intelligence/InvoiceProcessor/docs/permissions-matrix.md)
- [ ] Add a member/invite operations note under `docs/`

### 8) Risks / Rollback
- Risks:
  - Invite acceptance could race with self-serve provisioning if not ordered correctly
  - Role escalation bugs would be high impact
- Rollback plan:
  - Feature-flag the members UI and invite acceptance path until tested

### 9) Dependencies
- Blocked by:
  - Issue 2 schema changes
  - Issue 3 onboarding baseline
- Blocks:
  - Full self-serve + invite hybrid onboarding

### 10) Agent Execution Notes
- Recommended labels: `agent:ready`, `tdd`, `docs-required`, `track:members`, `phase:4`
- Target state flow: `Todo -> In Progress -> In Review -> Done`

---

## Issue 5

### Title
`Align app authz and RLS with owner manager org-wide MVP access`

### Suggested Linear Metadata
- Assignee: `Sachin`
- Labels: `agent:ready`, `tdd`, `docs-required`, `track:security`, `phase:5`

### 1) Context / Problem
- Current authorization still reflects location-scoped assumptions for non-admin users in parts of the app and database.
- The MVP requirement is simpler:
  - Owners are full org admins
  - Managers are org-wide operators for invoices and vendor rules
  - Only owners can manage members, org settings, and email connection actions
- App-layer authz and database RLS must match exactly.

Relevant references:
- [frontend/src/lib/authz.ts](/D:/repos/invoice_intelligence/InvoiceProcessor/frontend/src/lib/authz.ts)
- [db/migrations/0009_location_inbox_and_guardrails/up.sql](/D:/repos/invoice_intelligence/InvoiceProcessor/db/migrations/0009_location_inbox_and_guardrails/up.sql)
- [docs/permissions-matrix.md](/D:/repos/invoice_intelligence/InvoiceProcessor/docs/permissions-matrix.md)

### 2) Scope
- In scope:
  - Update app authz helpers
  - Update route guards
  - Update RLS policies and helper functions as needed
  - Allow managers to edit vendor rules
  - Keep org settings, invites, and all email connection actions owner-only
- Out of scope:
  - Email provider implementation
  - Members UI
  - Multi-location scoped permissions

### 3) Implementation Steps
1. Audit all API routes and query paths using current role and location checks.
2. Update app authz helpers for org-wide manager access.
3. Update vendor rule API guards to allow owner or manager.
4. Keep settings, member management, and email account APIs owner-only.
5. Update RLS helper functions and policies so runtime DB access matches app authz.
6. Add tests proving managers can perform allowed actions and are blocked from owner-only actions.

### 4) Success Criteria (Acceptance)
- [ ] Managers can manage invoices across the organization without location-based denial.
- [ ] Managers can create, update, and delete vendor rules.
- [ ] Managers cannot update organization settings.
- [ ] Managers cannot invite users or change roles.
- [ ] Managers cannot connect/test/replace/pause/resume/disconnect the organization inbox.
- [ ] Owners retain full org-wide control.

### 5) TDD Plan
1. Add failing authz tests for owner vs manager behavior.
2. Add/adjust route tests for vendor rules, invoices, settings, and email account routes.
3. Implement matching app authz and RLS changes.
4. Run full impacted frontend and worker test suites.

### 6) Required Tests
### Backend (if touched)
- `python -m pytest workers/tests/ -v --tb=short`

### Frontend (if touched)
- `npm run lint`
- `npx tsc --noEmit`

### Issue-specific tests
- Add tests for `authz.ts`
- Add tests for vendor rule APIs
- Add tests for settings APIs
- Add tests for email account APIs and invoice APIs covering owner/manager boundaries

### 7) Documentation Updates (Required)
- [ ] Update [docs/permissions-matrix.md](/D:/repos/invoice_intelligence/InvoiceProcessor/docs/permissions-matrix.md)
- [ ] Update [docs/PRD.md](/D:/repos/invoice_intelligence/InvoiceProcessor/docs/PRD.md)
- [ ] Update any authz/security runbook notes affected by the policy change

### 8) Risks / Rollback
- Risks:
  - Authz/RLS drift could create security gaps or break legitimate flows
  - Existing location-based assumptions in invoice flows may need careful cleanup
- Rollback plan:
  - Keep migration rollback scripts and revert route-guard changes if unexpected access regressions appear

### 9) Dependencies
- Blocked by:
  - Issue 1 role contract
  - Issue 2 schema groundwork if helper functions depend on new schema
- Blocks:
  - Email connection UI/provider work
  - Finalized members and onboarding production rollout

### 10) Agent Execution Notes
- Recommended labels: `agent:ready`, `tdd`, `docs-required`, `track:security`, `phase:5`
- Target state flow: `Todo -> In Progress -> In Review -> Done`
