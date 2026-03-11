# Permissions Matrix

This matrix reflects the current enforced runtime guardrails in the repo as of March 11, 2026. It separates:

- what is enforced today by code and RLS
- what is planned as the product moves toward open sign-up and sellable SaaS onboarding

## Roles Enforced Today

- `admin`: Org-wide operator with full invoice and configuration controls.
- `manager`: Operational user who can act on invoices within their assigned location.
- `staff`: Operational user scoped to an assigned location with narrower permissions.

## Current Access Rules

- Every authenticated request resolves to an app user in `public.users`.
- If no active app user exists, APIs return `403` with `ACCESS_NOT_PROVISIONED`.
- `admin` can operate across the organization.
- Non-admin users must have a valid `location_id`.
- Non-admin users are restricted to their assigned location.
- Vendor-rule and organization-level configuration updates are admin-only.
- Some environments still depend on pre-provisioned users; open sign-up provisioning is tracked separately and is not yet the guaranteed runtime path.

## Capability Matrix

| Capability | admin | manager | staff |
|---|---|---|---|
| View invoice list/detail/status/pdf | ✅ | ✅ (assigned location) | ✅ (assigned location) |
| Upload invoices (manual) | ✅ | ✅ (assigned location) | ✅ (assigned location) |
| Edit invoice fields/line items | ✅ | ✅ (assigned location) | ✅ (assigned location) |
| Approve invoice | ✅ | ✅ (assigned location) | ❌ |
| Export/re-export invoice | ✅ | ✅ (assigned location) | ❌ |
| Retry/reprocess invoice | ✅ | ✅ (assigned location) | ❌ |
| Reject/cancel invoice | ✅ | ✅ (assigned location) | ❌ |
| Resolve duplicate warnings | ✅ | ✅ (assigned location) | ❌ |
| Read organization settings | ✅ | ✅ | ✅ |
| Update organization settings | ✅ | ❌ | ❌ |
| Create/update/delete vendor rules | ✅ | ❌ | ❌ |
| View invoice history timeline | ✅ | ✅ (assigned location) | ✅ (assigned location) |

## Planned Transition

- Product direction is moving toward open sign-up, free-tier/demo onboarding, and later org consolidation/invites.
- Until webhook-driven auto-provisioning is implemented and deployed, do not assume new sign-ups automatically receive org/location access.
- When the open-signup path ships, this matrix should be extended to cover:
  - self-serve trial users
  - org creation at sign-up
  - invited users joining an existing org
  - multi-location assignment and consolidation behavior

## Location Inbox Model

- Email intake is currently location-scoped.
- Current worker runtime expects one configured intake scope per job.
- Required worker env for intake jobs:
  - `EMAIL_INTAKE_ORG_ID`
  - `EMAIL_INTAKE_LOCATION_ID`
- Intake jobs enforce location scope and `locations.intake_enabled = true`.
