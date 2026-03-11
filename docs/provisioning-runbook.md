# User Provisioning Runbook

This document describes the current runtime provisioning model and the transition path toward open sign-up.

## Current Runtime Behavior

As of March 11, 2026, the shipped Clerk webhook path still behaves as pre-provisioned access linking:

- A signed-in Clerk user is not active until a matching active row exists in `public.users`
- `/api/webhooks/clerk` links Clerk identities to existing app users by email
- If no matching active app user exists, protected routes return:
  - HTTP `403`
  - `error.code = ACCESS_NOT_PROVISIONED`

This is compatible with beta demos, internal users, and manually provisioned customer accounts.

## Target Direction

- Product direction is moving toward open sign-up and self-serve/free-tier onboarding.
- Auto-provisioning of org/location membership is tracked in Linear and is not yet the guaranteed default runtime path.
- Until that work ships, operators should continue using the manual provisioning flow below for any environment that has not been explicitly migrated.

## Manual Provisioning Flow

1. Identify target org and location IDs.
2. Insert or update a `public.users` row with:
   - `email` (stable identity key)
   - `clerk_dev_id` and/or `clerk_prod_id` (Clerk user IDs when known)
   - `external_id` (legacy compatibility column; keep populated for now)
   - `org_id`
   - `location_id` (required for non-admin users)
   - `role` (`admin`, `manager`, or `staff`)
   - `is_active = true`
3. If the user already exists by email, let `/api/webhooks/clerk` link IDs automatically on first `user.created`.

## Supabase SQL Snippets

### 1) Find org + location

```sql
select id, name from public.organizations order by created_at desc;
select id, org_id, name, is_active from public.locations where org_id = '<ORG_ID>'::uuid;
```

### 2) Create or update user by email

```sql
insert into public.users (
  org_id,
  location_id,
  email,
  display_name,
  role,
  is_active,
  external_id,
  clerk_dev_id,
  clerk_prod_id
)
values (
  '<ORG_ID>'::uuid,
  '<LOCATION_ID>'::uuid,
  'chris@openoasis.co',
  'Chris at Open Oasis',
  'admin',
  true,
  '<CLERK_DEV_USER_ID>',
  '<CLERK_DEV_USER_ID>',
  '<CLERK_PROD_USER_ID>'
)
on conflict (email)
do update set
  org_id = excluded.org_id,
  location_id = excluded.location_id,
  display_name = excluded.display_name,
  role = excluded.role,
  is_active = excluded.is_active,
  external_id = coalesce(excluded.external_id, public.users.external_id),
  clerk_dev_id = coalesce(excluded.clerk_dev_id, public.users.clerk_dev_id),
  clerk_prod_id = coalesce(excluded.clerk_prod_id, public.users.clerk_prod_id);
```

If Clerk IDs are not available yet, insert without them when schema constraints allow, then let `/api/webhooks/clerk` update the identity columns after the first `user.created`.

### 3) Validate access row

```sql
select id, email, external_id, clerk_dev_id, clerk_prod_id, org_id, location_id, role, is_active
from public.users
where lower(email) = lower('chris@openoasis.co');
```

## Deployment Checklist

- User row exists and `is_active = true`.
- Correct `org_id`.
- Non-admin users have `location_id` set to an active assigned location.
- Target location has `is_active = true`.
- Location intake flow (if used) has `locations.intake_enabled = true`.

## Transition Checklist for Open Sign-Up

Before declaring an environment open for self-serve sign-up, verify all of the following:

- Clerk webhook flow creates or links `organizations`, `locations`, and `users` correctly
- New users can sign up without manual SQL intervention
- Usage limits / free-tier plan fields exist if the flow depends on them
- Billing upgrade path is available if sign-up is meant to support sellable SaaS conversion
- This document is updated to mark that environment as auto-provisioned instead of manually provisioned
