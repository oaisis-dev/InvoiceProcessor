# User Provisioning Runbook (Invite-Only)

This project uses invite-only provisioning. A signed-in Clerk user is not active in Invoice Intelligence until a matching active row exists in `public.users`.

## MVP Scope (Current)

- One active user per org.
- One location per org.
- Active user role is `admin`.

## Expected Runtime Behavior

- If the Clerk account is not provisioned in `public.users`, API routes return:
  - HTTP `403`
  - `error.code = ACCESS_NOT_PROVISIONED`

## Onboarding Steps

1. Identify target org and location IDs.
2. Insert or update a `public.users` row with:
   - `email` (stable identity key)
   - `clerk_dev_id` and/or `clerk_prod_id` (Clerk user IDs when known)
   - `external_id` (legacy compatibility column; keep populated for now)
   - `email`
   - `org_id`
   - `location_id` (single active location)
   - `role` (`admin` for current MVP)
   - `is_active = true`
3. If the user already exists by email, let `/api/webhooks/clerk` link IDs automatically on first `user.created`.

## Supabase SQL Snippets

### 1) Find org + location

```sql
select id, name from public.organizations order by created_at desc;
select id, org_id, name, is_active from public.locations where org_id = '<ORG_ID>'::uuid;
```

### 2) Create or update user by email (Chris fix path)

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

If Clerk IDs are not available yet, insert with placeholders only where required by current schema constraints, then let `/api/webhooks/clerk` update by email on first `user.created`.

### 3) Validate access row

```sql
select id, email, external_id, clerk_dev_id, clerk_prod_id, org_id, location_id, role, is_active
from public.users
where lower(email) = lower('chris@openoasis.co');
```

## Deployment Checklist

- User row exists and `is_active = true`.
- Correct `org_id`.
- User has `location_id` set to the single active location.
- Target location has `is_active = true`.
- Location intake flow (if used) has `locations.intake_enabled = true`.
