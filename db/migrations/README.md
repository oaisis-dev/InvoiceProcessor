# Multi-org memberships migration — setup guide

This migration adds support for a single user belonging to multiple
organizations (e.g. accountants, multi-unit operators, staff at multiple
restaurants).

## Architecture

**Source of truth:**
- `user_organization_memberships` — which orgs a user can access + their role in each

**Derived / active-state:**
- `users.org_id`, `users.role`, `users.location_id` — the user's **currently active** org context. Still single-valued. Updated when the user switches orgs.
- Clerk `publicMetadata.org_id` — mirrors `users.org_id` for fast reads in server components.

**Why this design:**
- Zero RLS changes needed (existing policies keep working).
- `AuthContext` stays the same shape (`{orgId, role, locationId}`) → all 47 API routes work unchanged.
- Switching orgs is just: verify membership → update `users.org_id` → update Clerk metadata → reload.

## Files in this PR

| Path | Purpose |
| --- | --- |
| `db/migrations/0053_memberships_table/migration.sql` | Creates table, backfills from users, adds RLS |
| `db/migrations/0054_membership_rpcs/migration.sql` | Updates `provision_new_account` + `claim_organization_invitation` to write memberships |
| `apps/dashboard/src/lib/provisioning.ts` | `linkExistingUserIdentity` now upserts the membership row |
| `apps/dashboard/src/lib/organization-members.ts` | Member list / invite / role / deactivate now operate on memberships table |
| `apps/dashboard/src/app/api/auth/memberships/route.ts` | **NEW** — lists orgs the user belongs to |
| `apps/dashboard/src/app/api/auth/switch-org/route.ts` | **NEW** — switches active org |
| `apps/dashboard/src/components/org-switcher.tsx` | **NEW** — dropdown UI (only renders when user has 2+ orgs) |
| `apps/dashboard/src/components/app-sidebar.tsx` | Embeds switcher under the logo |
| `apps/dashboard/src/types/database.ts` | Adds `UserOrganizationMembership` type |

## Deploy order

### 1. Apply SQL migrations (Supabase → SQL Editor)

Apply in order:

```
db/migrations/0053_memberships_table/migration.sql
db/migrations/0054_membership_rpcs/migration.sql
```

**Important:** `002` uses `create or replace function` to overwrite two
existing RPCs (`provision_new_account`, `claim_organization_invitation`).
Before applying, open your Supabase dashboard → Database → Functions, find
those two functions, and copy their current definitions to a scratchpad so
you can roll back if needed.

If either function signature has drifted from the copies in `002`, update
`002` to match the current columns before applying.

### 2. Verify backfill

```sql
select
  (select count(*) from users where org_id is not null and is_active = true) as active_users,
  (select count(*) from user_organization_memberships where is_active = true) as memberships;
```

These should be equal. If not, investigate before proceeding.

### 3. Deploy app code

Deploy the dashboard normally — the new code is backwards-compatible. Users
will see the switcher only if they have 2+ memberships (initially: nobody).

### 4. Clerk configuration

**No changes required.** The refactor uses the existing
`publicMetadata.org_id` field; we just update it when the user switches orgs.

The one thing to confirm in the Clerk dashboard:
- **Clerk → Customization → Account Portal** (or wherever branding lives in your version): the "Clerk branding" toggle should be off if your instance is on a paid plan. (Not required for multi-org to work — just polish.)
- **Clerk Organizations feature:** leave **disabled**. We manage orgs ourselves in Supabase — enabling Clerk Orgs would duplicate the concept.

## How to test multi-org manually

1. Sign in as user A in org X (they'll see no switcher — only one org).
2. Have an admin of org Y invite user A's email (`/settings/members` in org Y).
3. User A accepts the invitation → now has 2 memberships.
4. User A should now see the switcher in the sidebar with both X and Y listed.
5. Clicking Y in the switcher should:
   - Update `users.org_id` to Y's id
   - Update Clerk metadata
   - Reload to `/home`
   - All dashboard data now scoped to Y

## Phase B (future cleanup)

When everything is stable, do a follow-up migration to:
1. Drop `users.org_id`, `users.role`, `users.location_id`
2. Refactor `requireAuthContext()` to read active org from Clerk
   `publicMetadata.org_id`, then look up the membership
3. Remove dual-writes in `updateMemberRole` / `deactivateMember`

Phase B is **not required** for multi-org to work — it's just a cleanup
step to make memberships the single source of truth.

## Rollback

If something breaks:

```sql
-- Restore the old RPCs from your scratchpad copy (step 1 above).
-- Then drop the new table — users table was never modified destructively:
drop view if exists public.v_user_memberships;
drop table if exists public.user_organization_memberships cascade;
```

The dashboard code paths that read from memberships will break, but the
core flows (auth, invoices, settings) will still work because they read
from `users.org_id` which was never modified.
