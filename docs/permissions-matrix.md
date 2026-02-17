# Permissions Matrix (MVP)

This matrix reflects the enforced API guardrails for OAI-28 under the current MVP scope: one location and one active user per organization.

## Roles

- `admin`: Org operator with full invoice and configuration controls.

## Deferred Roles (Post-MVP)

- `staff` and `manager` role distinctions are intentionally deferred.
- Multi-location authorization boundaries are intentionally deferred.

## Access Rules

- Every authenticated request resolves to an app user in `public.users`.
- If no active app user exists, APIs return `403` with `ACCESS_NOT_PROVISIONED`.
- MVP organizations operate as a single location.
- The active user is currently an admin user.

## Capability Matrix

| Capability | admin |
|---|---|
| View invoice list/detail/status/pdf | ✅ |
| Upload invoices (manual) | ✅ |
| Edit invoice fields/line items | ✅ |
| Approve invoice | ✅ |
| Export/re-export invoice | ✅ |
| Retry/reprocess invoice | ✅ |
| Reject/cancel invoice | ✅ |
| Resolve duplicate warnings | ✅ |
| Read organization settings | ✅ |
| Update organization settings | ✅ |
| Create/update/delete vendor rules | ✅ |
| View invoice history timeline | ✅ |

## Location Inbox Model

- One intake inbox per organization/location (single-store MVP).
- One Cloud Run email intake job.
- Required worker env for intake jobs:
  - `EMAIL_INTAKE_ORG_ID`
  - `EMAIL_INTAKE_LOCATION_ID`
- Intake jobs enforce location scope and `locations.intake_enabled = true`.
