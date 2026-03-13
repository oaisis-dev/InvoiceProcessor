# Permissions Matrix

This matrix reflects the approved MVP contract as of March 13, 2026. It is the target role model for the onboarding, invites, authz, and inbox work now entering implementation.

It also separates:

- the user-facing product roles we want to ship
- the lowest-risk internal mapping to the current codebase

## MVP Roles

- `Owner`: full workspace and organization administrator.
- `Manager`: org-wide operational user for invoices and vendor rules.

## Internal Mapping For MVP

- User-facing `Owner` maps to the current internal `admin` role.
- User-facing `Manager` maps to the current internal `manager` role.
- `staff` remains a legacy/internal role and is not part of the MVP product contract.

This lets implementation start without a wide enum rename across schema, API guards, tests, and docs.

## Core Rules

- Every authenticated request must resolve to an active app user in `public.users`.
- Every workspace, including an `individual` workspace, is still backed by `organizations + locations` under the hood.
- Every workspace must have one explicit default location.
- The single active email inbox for the workspace is attached to that default location.
- `Owner` is the only role allowed to manage members, org settings, and inbox actions.
- `Manager` is an org-wide operator, not a location-scoped user, for MVP.
- `Manager` cannot invite users, change roles, update org identity/settings, or manage the inbox connection.
- At least one `Owner` must remain in every workspace at all times.
- Ownership transfer must be supported before removing or demoting the last owner.
- All sensitive actions taken by either role must be audit logged.

## Capability Matrix

| Capability | Owner | Manager |
|---|---|---|
| Complete first-login onboarding | Yes | No |
| Invite users | Yes | No |
| Revoke/resend invites | Yes | No |
| Promote/demote members | Yes | No |
| Transfer ownership | Yes | No |
| View invoice list/detail/status/pdf | Yes | Yes |
| Upload invoices | Yes | Yes |
| Edit invoice fields/line items | Yes | Yes |
| Approve invoice | Yes | Yes |
| Export/re-export invoice | Yes | Yes |
| Retry/reprocess invoice | Yes | Yes |
| Reject/cancel invoice | Yes | Yes |
| Resolve duplicate warnings | Yes | Yes |
| Read organization settings | Yes | Yes |
| Update organization settings | Yes | No |
| Create/update/delete vendor rules | Yes | Yes |
| View inbox health/status | Yes | Yes |
| Connect inbox | Yes | No |
| Test inbox connection | Yes | No |
| Replace inbox connection | Yes | No |
| Pause/resume inbox polling | Yes | No |
| Disconnect inbox | Yes | No |
| View audit history UI | Yes | MVP optional |

## Implementation Notes

- The current runtime still contains location-scoped assumptions for non-admin users in app authz and RLS; those will be removed as part of the Owner/Manager alignment work.
- The inbox remains location-owned so future multi-location expansion does not require another data-model reset.
- If true location-scoped roles are added later, scope should be modeled separately from role rather than redefining `Manager`.

## Future Expansion

- Add explicit access scope (`organization` vs `location`) when multi-location role assignment becomes a product requirement.
- Reintroduce a location-scoped operational role only when there is a real need for restricted cross-location visibility.
- Decide later whether managers should have audit-log UI visibility beyond action-specific history surfaces.
