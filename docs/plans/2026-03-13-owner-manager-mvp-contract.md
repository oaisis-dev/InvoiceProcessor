# Owner / Manager MVP Contract

This note captures the approved MVP role and workspace contract that downstream schema, onboarding, invites, authz, and inbox work should implement.

## Product Roles

- `Owner`
  - Full workspace administration
  - Can invite, revoke, resend, promote, demote, and transfer ownership
  - Can update organization/workspace settings
  - Can manage the inbox connection
  - Can manage invoices and vendor rules
- `Manager`
  - Org-wide invoice operator
  - Can manage invoices across the workspace
  - Can create, update, and delete vendor rules
  - Cannot manage members
  - Cannot manage org/workspace settings
  - Cannot connect, test, replace, pause, resume, or disconnect the inbox

## Internal Mapping

- Product `Owner` maps to the current internal `admin` role for MVP.
- Product `Manager` maps to the current internal `manager` role.
- `staff` is not part of the MVP product contract and should not be exposed in onboarding or member-management UX.

## Workspace Model

- `Individual` and `Organization` are onboarding choices, not separate backend models.
- Both paths provision:
  - one organization/workspace
  - one default location
  - one owner membership
- The default location exists to preserve compatibility with current invoice and inbox models and to support future multi-location expansion.

## Inbox Model

- MVP allows exactly one active inbox per workspace.
- The inbox is attached to the default location.
- Owners manage the inbox connection and verification lifecycle.
- Managers may view inbox health/status surfaces, but they do not control the connection.

## Guardrails

- Every workspace must always retain at least one owner.
- Ownership transfer must be supported before demoting or removing the last owner.
- Sensitive actions taken by either role must be audit logged.
- Future location-specific access should be modeled as scope, not by redefining `Manager`.

## Delivery Sequencing

1. Lock the contract in docs.
2. Add schema support for workspace type, default location, invitations, and single-inbox constraints.
3. Implement onboarding for `Individual` and `Organization`.
4. Implement owner-managed invites and member lifecycle.
5. Align app authz and RLS with the contract before building inbox/provider UX changes.
