# Beta Manual QA Checklist: Onboarding, Membership, and Email Intake

**Last updated:** March 15, 2026  
**Audience:** Product, engineering, and ops teammates validating the deployed beta environment  
**Scope:** Manual verification of the onboarding, membership, and email intake feature set already shipped to the deployed beta environment  

This checklist is for the **deployed beta** only.

- Migrations are assumed to already be applied.
- Do not use local run commands from other docs for this pass.
- Do not run destructive or failure-injection tests in beta unless explicitly approved.

## Features Under Test

This checklist is explicitly for the following shipped beta features:

- self-serve first-login onboarding
- `Individual` versus `Organization` workspace creation
- owner-managed member invites and invite acceptance
- owner versus manager permission boundaries
- single workspace inbox attached to the default location
- Gmail inbox connection, verification, and intake
- Microsoft / Outlook inbox connection, verification, and intake
- invoice ingestion from the connected workspace inbox
- audit logging for the above sensitive actions

## 1. Test Guardrails

- Use dedicated beta test accounts, not customer identities.
- Use one dedicated Gmail inbox and one dedicated Outlook inbox for testing.
- Use clearly marked test PDFs and subjects.
- Avoid repeated reconnect/disconnect churn unless the inbox is dedicated to testing.
- Do not intentionally corrupt OAuth config, tokens, or provider permissions in beta.
- Do not test legacy IMAP fallback in beta.

## 2. Required Test Identities

- `owner-org@example.com`
- `manager-org@example.com`
- `individual@example.com`

Use separate browser profiles or incognito sessions so Clerk sessions do not bleed across accounts.

## 3. Pre-Flight Checks

- [ ] Beta frontend is reachable.
- [ ] Clerk sign-in and sign-up are working in beta.
- [ ] Supabase-backed app data is reachable in beta.
- [ ] Google OAuth callback is configured for beta.
- [ ] Microsoft OAuth callback is configured for beta.
- [ ] A dedicated Gmail beta inbox is available.
- [ ] A dedicated Outlook beta inbox is available.
- [ ] The latest migrations, including `0024_email_ingestion_ack_state`, are applied.

## 4. Individual Onboarding

- [ ] Sign up as `individual@example.com`.
- [ ] User is redirected to `/getting-started`.
- [ ] User can choose `Individual`.
- [ ] User can confirm or edit workspace name.
- [ ] On submit, onboarding completes successfully.
- [ ] User lands in the dashboard.

Expected result:

- one personal workspace is created
- one default location exists behind the scenes
- no invite flow is required

## 5. Organization Onboarding

- [ ] Sign up as `owner-org@example.com`.
- [ ] User is redirected to `/getting-started`.
- [ ] User can choose `Organization`.
- [ ] User can enter organization name.
- [ ] On submit, onboarding completes successfully.
- [ ] User lands in the dashboard.
- [ ] Owner can access settings, members, and email inbox screens.

Expected result:

- organization is created
- default location is created
- owner role is applied correctly

## 6. Invite And Join Flow

As the owner:

- [ ] Open `/settings/members`.
- [ ] Invite `manager-org@example.com`.
- [ ] Pending invite appears in the UI.
- [ ] Resend/refresh is available.
- [ ] Revoke is available.

As the invited manager:

- [ ] Sign in as `manager-org@example.com`.
- [ ] User is prompted to join the invited workspace.
- [ ] User does not get a new self-serve workspace automatically.
- [ ] Accepting the invite joins the existing org.
- [ ] User lands in the org dashboard after acceptance.

Optional decline path:

- [ ] Decline the invite.
- [ ] User is allowed back into self-serve onboarding.

## 7. Owner And Manager Boundaries

As `owner-org@example.com`:

- [ ] Can access `/settings`
- [ ] Can access `/settings/members`
- [ ] Can access `/settings/email-accounts`
- [ ] Can invite or revoke users
- [ ] Can edit vendor rules
- [ ] Can connect, test, pause, resume, re-enable, and disconnect inboxes

As `manager-org@example.com`:

- [ ] Can view invoices
- [ ] Can upload invoices
- [ ] Can manage invoice operations
- [ ] Can edit vendor rules
- [ ] Can view inbox health
- [ ] Cannot invite users
- [ ] Cannot manage members
- [ ] Cannot update org settings
- [ ] Cannot connect or modify inbox configuration

## 8. Google Inbox Flow

As the owner:

- [ ] Open `/settings/email-accounts`.
- [ ] Click `Connect Gmail`.
- [ ] Complete the Google OAuth flow.
- [ ] The connected inbox is shown on the page.

Expected result:

- the inbox is attached to the default location
- only one workspace inbox is shown

### 8.1 Empty Inbox Verification

- [ ] Connect a Gmail inbox with no messages.
- [ ] First verification fails cleanly.
- [ ] The UI explains that a test email is required.
- [ ] The inbox remains inactive.

### 8.2 Seed Email Activation

- [ ] Send one test email into the connected Gmail inbox.
- [ ] Click `Test connection`.
- [ ] Verification succeeds.
- [ ] Inbox becomes active.
- [ ] Verified state is shown in the UI.

### 8.3 Single Inbox Enforcement

- [ ] Attempt to connect another inbox while the Gmail inbox exists.
- [ ] Attempt again while the Gmail inbox is paused.

Expected result:

- second connection is blocked until the current one is disconnected

### 8.4 Pause / Resume / Disconnect

- [ ] Pause the inbox.
- [ ] Resume the inbox.
- [ ] Disconnect the inbox.
- [ ] Empty inbox state returns.

Expected result:

- owner-only actions work
- workspace returns to zero connected inboxes after disconnect

## 9. Microsoft / Outlook Inbox Flow

Repeat the same validation with the dedicated Outlook inbox.

- [ ] Connect Outlook.
- [ ] Verify empty inbox behavior.
- [ ] Send one seed email.
- [ ] Run `Test connection`.
- [ ] Confirm verified and active state.
- [ ] Confirm pause, resume, and disconnect behavior.

Expected result:

- Outlook flow behaves consistently with Gmail

## 10. Invoice Email Intake

With an active verified inbox:

- [ ] Send one invoice email with one PDF attachment.
- [ ] Wait for the scheduled worker poll in beta.
- [ ] Confirm email ingestion is created.
- [ ] Confirm invoice row is created and queued.
- [ ] Confirm inbox health reflects a successful poll.

Duplicate safety:

- [ ] Re-send the same invoice email or the same PDF attachment.
- [ ] Confirm no duplicate invoice is created.

## 11. Worker Recovery Sanity

These checks are safe in beta if the failure state already exists naturally. Do not force failures just to satisfy this section.

- [ ] If an inbox is shown as `Worker disabled`, use `Re-enable`.
- [ ] Confirm the inbox becomes active again after re-enable.
- [ ] Confirm polling resumes normally afterward.

Expected result:

- worker-disabled inboxes can recover through the owner action path

## 12. Audit Trail Sanity

Confirm that audit entries exist for:

- [ ] onboarding completed
- [ ] workspace created
- [ ] invite sent
- [ ] invite accepted
- [ ] invite declined, if tested
- [ ] invite revoked, if tested
- [ ] member role changed, if tested
- [ ] vendor rule updated
- [ ] inbox connected
- [ ] inbox tested
- [ ] inbox paused
- [ ] inbox resumed or re-enabled
- [ ] inbox disconnected

## 13. Recommended Beta Execution Order

1. Individual onboarding
2. Organization onboarding
3. Invite manager and accept invite
4. Owner versus manager permission checks
5. Gmail connect flow
6. Seed email and test connection
7. One invoice ingestion through Gmail
8. Optional Outlook pass in the same org only if the Gmail inbox is disconnected first
9. Audit trail sanity check

## 14. Go / No-Go Notes

Treat these as beta blockers:

- onboarding creates the wrong workspace type or fails to land in the app
- invited users get a new workspace instead of joining the org
- managers can invite users or modify inbox configuration
- owners cannot connect or verify inboxes
- empty inboxes show as fully healthy
- a second inbox can be connected without disconnecting the first
- invoice emails do not create queued invoices
- audit entries are missing for sensitive actions

## 15. QA Signoff Log

| Area | Tester | Date | Result | Notes |
|---|---|---|---|---|
| Individual onboarding |  |  |  |  |
| Organization onboarding |  |  |  |  |
| Invite and join flow |  |  |  |  |
| Owner and manager boundaries |  |  |  |  |
| Gmail inbox flow |  |  |  |  |
| Outlook inbox flow |  |  |  |  |
| Invoice email intake |  |  |  |  |
| Audit trail sanity |  |  |  |  |
