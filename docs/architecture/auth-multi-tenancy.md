# Authentication & Multi-Tenancy

## Overview

Invoice Intelligence (II) implements a multi-tenant SaaS architecture where tenant isolation is enforced at every layer of the stack: frontend middleware, API route handlers, and database Row-Level Security (RLS) policies. The system uses **Clerk** for authentication and **Supabase (PostgreSQL)** for data persistence with RLS as the final enforcement boundary.

### Authentication Strategy

- **Identity Provider:** Clerk manages user authentication, session tokens, and JWT issuance.
- **Token Format:** Clerk issues JWTs with a configurable `supabase` template that embeds claims (`sub`, `org_id`) used by Supabase RLS policies.
- **User Provisioning:** Invite-only. Users are pre-created in the database; Clerk webhook events link Clerk identities to existing records. Self-registration is not supported.

### Why Clerk

Clerk was selected for several reasons:
1. Drop-in Next.js integration with middleware-level route protection.
2. JWT templates that allow embedding custom claims (e.g., `org_id`) directly into tokens consumed by Supabase.
3. Webhook-driven user lifecycle management, eliminating the need for custom signup flows.
4. Separation of concerns: Clerk owns authentication; the application owns authorization.

### Multi-Tenancy Approach

The tenancy model is **Organization > Location > User**, enforced through a combination of:
- Clerk JWT claims carrying the user's `sub` (Clerk user ID)
- Application-level user lookup resolving org/location/role context
- Supabase RLS policies using SQL helper functions that extract identity from the JWT

All data tables that contain tenant data are scoped by `org_id`. Tables that support location-level scoping additionally filter by `location_id` based on the user's role.

---

## Authentication Flow

The end-to-end authentication flow from user login through database query:

```
                                    AUTHENTICATION FLOW
                                    ===================

  Browser                Clerk              Next.js              Supabase
    |                      |                   |                    |
    |  1. Login (email/    |                   |                    |
    |     password/SSO)    |                   |                    |
    |--------------------->|                   |                    |
    |                      |                   |                    |
    |  2. Session cookie + |                   |                    |
    |     JWT issued       |                   |                    |
    |<---------------------|                   |                    |
    |                      |                   |                    |
    |  3. Request to       |                   |                    |
    |     /api/invoices    |                   |                    |
    |--------------------->|                   |                    |
    |                      |  4. Middleware     |                    |
    |                      |     validates JWT  |                    |
    |                      |  (clerkMiddleware) |                    |
    |                      |------------------>|                    |
    |                      |                   |                    |
    |                      |                   | 5. requireAuthContext()
    |                      |                   |    - auth() gets Clerk userId
    |                      |                   |    - getToken({template:"supabase"})
    |                      |                   |    - Creates Supabase client with
    |                      |                   |      JWT as Authorization header
    |                      |                   |    - Looks up app user by
    |                      |                   |      clerk_dev_id / clerk_prod_id /
    |                      |                   |      external_id
    |                      |                   |    - Returns AuthContext{orgId,
    |                      |                   |      role, locationId, supabase}
    |                      |                   |                    |
    |                      |                   | 6. API route uses  |
    |                      |                   |    scoped Supabase |
    |                      |                   |    client for query|
    |                      |                   |------------------->|
    |                      |                   |                    |
    |                      |                   |                    | 7. RLS policies
    |                      |                   |                    |    extract sub from
    |                      |                   |                    |    JWT claims, resolve
    |                      |                   |                    |    org_id, filter rows
    |                      |                   |                    |
    |                      |                   | 8. Filtered data   |
    |                      |                   |<-------------------|
    |  9. JSON response    |                   |                    |
    |<---------------------|-------------------|                    |
```

### Step-by-Step Breakdown

1. **User authenticates with Clerk** via the sign-in page (`/sign-in`). Clerk handles credential validation, MFA, and session creation.

2. **Clerk issues a session.** The browser receives a session cookie managed by Clerk's SDK.

3. **Browser makes an API request.** The session cookie is included automatically.

4. **Next.js middleware intercepts the request.** The `clerkMiddleware` function validates the session. Public routes (`/sign-in`, `/sign-up`, `/api/webhooks`) are excluded from protection.

5. **API route calls `requireAuthContext()`.** This function:
   - Calls Clerk's `auth()` to extract the `userId` from the validated session.
   - Calls `getToken({ template: "supabase" })` to get a JWT containing claims that Supabase can interpret.
   - Creates a Supabase client with this JWT set as the `Authorization: Bearer` header.
   - Queries the `users` table to find the application user matching the Clerk ID (checking `external_id`, `clerk_dev_id`, and `clerk_prod_id`).
   - Returns an `AuthContext` object containing `orgId`, `role`, `locationId`, and the scoped Supabase client.

6. **The API route executes its business logic** using the scoped Supabase client. All queries through this client automatically have the JWT available for RLS evaluation.

7. **Supabase RLS policies evaluate the JWT.** Helper functions like `current_user_org_id()` extract the `org_id` claim from the JWT and compare it against row data.

8. **Only matching rows are returned.** The database itself enforces that no cross-tenant data leaks.

9. **Filtered results are returned to the browser.**

---

## Clerk Integration

### Setup

Clerk is integrated into the Next.js frontend using `@clerk/nextjs`. The relevant configuration:

| Environment Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Client-side Clerk SDK initialization |
| `CLERK_SECRET_KEY` | Server-side Clerk API access |
| `CLERK_WEBHOOK_SIGNING_SECRET_DEV` | Webhook signature verification (dev Clerk instance) |
| `CLERK_WEBHOOK_SECRET_PROD` | Webhook signature verification (prod Clerk instance) |

### Middleware Configuration

**File:** `frontend/src/middleware.ts`

```typescript
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

const isPublicRoute = createRouteMatcher([
  "/sign-in(.*)",
  "/sign-up(.*)",
  "/api/webhooks(.*)",
]);

export default clerkMiddleware(async (auth, request) => {
  if (!isPublicRoute(request)) {
    await auth.protect();
  }
});
```

The middleware runs on every request matching the configured route patterns. It protects all routes except:
- `/sign-in` and `/sign-up` -- authentication pages
- `/api/webhooks` -- Clerk webhook endpoint (must be publicly accessible for Clerk to deliver events)

For protected routes, `auth.protect()` verifies the session and returns a 401 if the user is not authenticated.

### Webhook Sync (User Provisioning)

**File:** `frontend/src/app/api/webhooks/clerk/route.ts`

Clerk delivers webhook events when user records change. The webhook handler processes three event types:

#### `user.created`

This is the core provisioning flow. II is an **invite-only system** -- users must be pre-created in the database before they can sign up with Clerk.

```
  Admin pre-creates user          User signs up            Clerk webhook fires
  in database with email    --->  via Clerk          --->  Links Clerk ID to
  (no Clerk ID yet)               (email/password)         existing user record
```

The handler:
1. Extracts the primary email from the Clerk event payload.
2. Looks up a pre-existing user in the `users` table by email.
3. If found, updates the user record with the Clerk ID (`clerk_dev_id` or `clerk_prod_id` depending on the Clerk environment).
4. If no matching user exists, logs a warning. The user will receive a 403 `ACCESS_NOT_PROVISIONED` error when they try to use the application.

#### `user.updated`

Syncs profile changes (email, display name) from Clerk back to the application database.

#### `user.deleted`

Soft-deactivates the user by setting `is_active = false`. The user record is preserved for audit trail integrity.

### Multi-Environment Identity

**Migration:** `db/migrations/0010_clerk_multi_env_identity.up.sql`

II supports separate Clerk instances for development and production. Each user record has three identity columns:

| Column | Purpose |
|---|---|
| `external_id` | Legacy single-environment Clerk ID (backward compatibility) |
| `clerk_dev_id` | Clerk user ID from the development Clerk instance |
| `clerk_prod_id` | Clerk user ID from the production Clerk instance |

The webhook handler determines which column to populate based on which webhook signing secret successfully verified the event. Both columns have unique partial indexes (`WHERE column IS NOT NULL`) to prevent duplicate mappings.

The `requireAuthContext()` function queries all three columns to find the application user:

```typescript
.or(
  `external_id.eq.${userId},clerk_dev_id.eq.${userId},clerk_prod_id.eq.${userId}`
)
```

---

## Organization Model

### Hierarchy

```
Organization (org)
  |
  +-- Location(s)
  |     |
  |     +-- Users (assigned to a specific location, or null for admins)
  |     |
  |     +-- Invoices (scoped to org + location)
  |     |
  |     +-- Email Ingestions (scoped to org + location)
  |
  +-- Vendor Rules (org-level, shared across locations)
  |
  +-- Audit Logs (org-level)
```

### Table Schema

**organizations**

```sql
CREATE TABLE organizations (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name        TEXT NOT NULL,
    slug        TEXT NOT NULL UNIQUE,
    logo_url    TEXT,
    settings    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

**locations**

```sql
CREATE TABLE locations (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id          UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    address         TEXT,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    intake_email    TEXT,              -- email address for this location's intake
    intake_enabled  BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

**users**

```sql
CREATE TABLE users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id          UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    location_id     UUID REFERENCES locations(id) ON DELETE SET NULL,
    external_id     TEXT NOT NULL UNIQUE,
    clerk_dev_id    TEXT,
    clerk_prod_id   TEXT,
    email           TEXT NOT NULL,
    display_name    TEXT,
    role            TEXT NOT NULL DEFAULT 'staff'
                      CHECK (role IN ('admin', 'manager', 'staff')),
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### Scoping Rules

| Role | Org Access | Location Access |
|---|---|---|
| `admin` | Full access to all data in their org | Can see all locations |
| `manager` | Full access to their assigned location | Restricted to their `location_id` |
| `staff` | Read/write access to their assigned location | Restricted to their `location_id` |

- **Admins** have `location_id = NULL` (or any value) and can access all locations within their organization.
- **Managers** and **staff** are assigned to a specific location and can only see data for that location.

### MVP Scope

The current MVP operates with a simplified model:
- One active user per organization (admin role).
- One location per organization.
- `staff` and `manager` role distinctions are implemented in code and RLS policies but are deferred for enforcement in production. See `docs/permissions-matrix.md`.

---

## Tenant Context Propagation

The tenant context (`org_id`, `location_id`, `role`) flows from the frontend through the API layer to the database. This section traces that propagation path.

### Frontend Layer

#### Server Components and Route Handlers

**File:** `frontend/src/lib/supabase/server.ts`

```typescript
export async function createServerClient(): Promise<SupabaseClient> {
  const token = await getSupabaseToken();  // Clerk JWT with "supabase" template

  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      },
    }
  );
}
```

The Supabase client is created with the **anon key** (not the service role key). The Clerk JWT is passed as the `Authorization` header. Supabase uses this JWT to:
1. Authenticate the request (anon key + valid JWT = `authenticated` role).
2. Make JWT claims available to RLS policies via `current_setting('request.jwt.claims', true)`.

#### Client Components

**File:** `frontend/src/lib/supabase/client.ts`

Client-side components use a Supabase client that fetches a fresh Clerk token on each request:

```typescript
export function useSupabaseClient(): SupabaseClient {
  const { session } = useSession();

  return useMemo(() => {
    return createClient(url, anonKey, {
      global: {
        fetch: async (url, options = {}) => {
          let clerkToken = await session.getToken({ template: "supabase" });
          // Falls back to default JWT if template not configured
          headers.set("Authorization", `Bearer ${clerkToken}`);
          return fetch(url, { ...options, headers });
        },
      },
    });
  }, [session]);
}
```

### API Layer

**File:** `frontend/src/lib/authz.ts`

Every protected API route calls `requireAuthContext()` as its first operation:

```typescript
export async function requireAuthContext(): Promise<AuthResult> {
  // 1. Get Clerk user ID from session
  const { userId } = await auth();
  if (!userId) {
    return { context: null, error: unauthorizedResponse() };  // 401
  }

  // 2. Create Supabase client with Clerk JWT
  const supabase = await createServerClient();

  // 3. Resolve application user (org, role, location)
  const { data: appUser } = await supabase
    .from("users")
    .select("id, org_id, role, location_id, is_active")
    .or(`external_id.eq.${userId},clerk_dev_id.eq.${userId},clerk_prod_id.eq.${userId}`)
    .maybeSingle();

  // 4. Reject if user not provisioned or inactive
  if (!appUser || !appUser.is_active) {
    return { context: null, error: accessNotProvisionedResponse() };  // 403
  }

  // 5. Return resolved context
  return {
    context: {
      clerkUserId: userId,
      appUserId: appUser.id,
      orgId: appUser.org_id,
      role: appUser.role,
      locationId: appUser.location_id,
      supabase,  // Scoped client -- all queries go through RLS
    },
    error: null,
  };
}
```

The `AuthContext` type returned to API routes:

```typescript
export type AuthContext = {
  clerkUserId: string;   // Clerk identity (e.g., "user_2abc...")
  appUserId: string;     // Application user UUID
  orgId: string;         // Organization UUID
  role: UserRole;        // "admin" | "manager" | "staff"
  locationId: string | null;  // Location UUID (null for admins)
  supabase: SupabaseClient;   // RLS-scoped Supabase client
};
```

### Database Layer

When the Supabase client makes a query, the JWT is transmitted in the `Authorization` header. Supabase (via PostgREST) sets the JWT claims as a PostgreSQL session variable accessible via `current_setting('request.jwt.claims', true)`.

RLS helper functions extract tenant context from these claims:

```sql
-- Extract org_id from JWT claims
CREATE OR REPLACE FUNCTION public.current_user_org_id()
RETURNS uuid
LANGUAGE sql STABLE
AS $$
  SELECT COALESCE(
    (current_setting('request.jwt.claims', true)::jsonb ->> 'org_id')::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid
  );
$$;

-- Extract Clerk user ID (sub claim) from JWT
CREATE OR REPLACE FUNCTION public.current_user_external_id()
RETURNS text
LANGUAGE sql STABLE
AS $$
  SELECT current_setting('request.jwt.claims', true)::jsonb ->> 'sub';
$$;
```

### Processing Worker (Backend)

**File:** `workers/src/main.py`

The processing worker (FastAPI on Cloud Run) uses a **service role key**, which **bypasses RLS entirely**. This is by design:

```python
class SupabaseClientManager:
    def __init__(self, url: str, service_role_key: str, timeout: float = 30.0) -> None:
        options = ClientOptions(postgrest_client_timeout=int(timeout))
        self._client: Client = create_client(url, service_role_key, options)
```

The worker receives `org_id` and `invoice_id` from Pub/Sub messages and uses them as explicit query parameters rather than relying on RLS:

```python
# From the /process endpoint
invoice_id = payload.get("invoice_id")
org_id = payload.get("org_id")

# Repositories filter by explicit parameters
self._db.client.table(TABLE).select("*").eq("id", invoice_id).execute()
self._db.client.table(TABLE).select("*").eq("org_id", org_id).execute()
```

This is a deliberate architecture decision: the worker is a trusted service that processes invoices in the background. It does not operate within a user session context and needs to write to tables (status updates, line items, processing jobs) without the overhead of user-scoped JWT validation.

---

## Row-Level Security (RLS)

RLS is the deepest layer of defense in the multi-tenancy model. Even if an application-level bug allows incorrect data to be queried, the database itself will not return rows that do not match the authenticated user's org and location scope.

### RLS-Protected Tables

Every table containing tenant data has RLS enabled:

| Table | RLS Scope | Policy Pattern |
|---|---|---|
| `organizations` | `id = current_user_org_id()` | Direct org match |
| `users` | `org_id = current_user_org_id()` | Direct org match |
| `locations` | `org_id = current_user_org_id()` | Direct org match |
| `invoices` | `org_id` + location scope | Org + role-based location check |
| `invoice_line_items` | Via parent invoice | JOIN to invoices for org + location |
| `processing_jobs` | Via parent invoice | JOIN to invoices for org + location |
| `vendor_rules` | `org_id` | Org match; write requires admin role |
| `audit_logs` | `org_id = current_user_org_id()` | Direct org match |
| `email_ingestions` | `org_id` + location scope | Org + role-based location check |
| `email_attachments` | Via parent ingestion | JOIN to email_ingestions for org + location |

### Policy Evolution

The RLS policies evolved through two major migrations:

1. **Migration 0001/0003 -- Org-only scoping:** All policies checked `org_id = current_user_org_id()`. This ensured basic tenant isolation but did not enforce location boundaries.

2. **Migration 0009 -- Role + location scoping:** Replaced org-only policies with role-aware policies. Admins see all locations; non-admins are restricted to their assigned location.

### Helper Functions

Three SQL helper functions power the RLS policies:

```sql
-- Returns the current user's org_id from JWT claims
CREATE OR REPLACE FUNCTION public.current_user_org_id() RETURNS uuid

-- Returns the current user's role by looking up the user record
CREATE OR REPLACE FUNCTION public.current_user_role() RETURNS text

-- Returns the current user's location_id by looking up the user record
CREATE OR REPLACE FUNCTION public.current_user_location_id() RETURNS uuid

-- Checks if the current user can access a given location
CREATE OR REPLACE FUNCTION public.can_access_location(p_location_id uuid) RETURNS boolean
```

The `can_access_location()` function implements the core location-scoping logic:

```sql
CREATE OR REPLACE FUNCTION public.can_access_location(p_location_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE
AS $$
  SELECT CASE
    WHEN public.current_user_role() = 'admin' THEN TRUE
    WHEN p_location_id IS NULL THEN FALSE
    ELSE p_location_id = public.current_user_location_id()
  END;
$$;
```

### Policy Examples

**Direct org-scoped table (vendor_rules -- read):**

```sql
CREATE POLICY vendor_rules_select_scoped
  ON public.vendor_rules FOR SELECT
  USING (org_id = public.current_user_org_id());
```

**Direct org-scoped table with admin-only writes (vendor_rules -- insert):**

```sql
CREATE POLICY vendor_rules_insert_admin_only
  ON public.vendor_rules FOR INSERT
  WITH CHECK (
    org_id = public.current_user_org_id()
    AND public.current_user_role() = 'admin'
  );
```

**Org + location-scoped table (invoices -- select):**

```sql
CREATE POLICY invoices_select_scoped
  ON public.invoices FOR SELECT
  USING (
    org_id = public.current_user_org_id()
    AND (
      public.current_user_role() = 'admin'
      OR public.can_access_location(location_id)
    )
  );
```

**Child table scoped via parent join (invoice_line_items -- select):**

```sql
CREATE POLICY invoice_line_items_select_scoped
  ON public.invoice_line_items FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = invoice_line_items.invoice_id
        AND i.org_id = public.current_user_org_id()
        AND (
          public.current_user_role() = 'admin'
          OR public.can_access_location(i.location_id)
        )
    )
  );
```

### RPC Functions and RLS

Some operations use PostgreSQL RPC functions with `SECURITY DEFINER` or `SECURITY INVOKER`:

| Function | Security Mode | RLS Behavior |
|---|---|---|
| `upsert_line_items()` | `SECURITY DEFINER` | Bypasses RLS (called by worker with service role) |
| `acquire_processing_lock()` | `SECURITY DEFINER` | Bypasses RLS (called by worker with service role) |
| `get_dashboard_stats_aggregate()` | `SECURITY INVOKER` | Respects RLS (caller's JWT applies to the query) |

The `get_dashboard_stats_aggregate()` function filters by `org_id = public.current_user_org_id()` explicitly, providing a double guarantee: the function's own WHERE clause plus RLS policies on the underlying `invoices` table.

---

## Permission Model

### Roles

| Role | Description | MVP Status |
|---|---|---|
| `admin` | Organization operator with full access | Active |
| `manager` | Location-level operator with invoice management | Defined, deferred |
| `staff` | Location-level user with basic access | Defined, deferred |

### Capability Matrix

| Capability | admin | manager | staff |
|---|---|---|---|
| View invoices (own location) | Yes | Yes | Yes |
| View invoices (all locations) | Yes | No | No |
| Upload invoices | Yes | Yes | Yes |
| Edit invoice fields/line items | Yes | Yes | No |
| Approve invoice | Yes | Yes | No |
| Cancel/reject invoice | Yes | Yes | No |
| Export invoices | Yes | Yes | No |
| Retry/reprocess invoice | Yes | Yes | No |
| Resolve duplicate warnings | Yes | Yes | No |
| Read organization settings | Yes | Yes | Yes |
| Update organization settings | Yes | No | No |
| Create/update/delete vendor rules | Yes | No | No |
| View audit logs | Yes | Yes | Yes |
| Delete invoices | Yes | Yes | No |

### Permission Enforcement Points

Permissions are enforced at two layers:

**1. Application layer** (`frontend/src/lib/authz.ts`):

```typescript
// Role-based access control
export function assertRole(
  context: AuthContext,
  allowedRoles: UserRole[],
  errorCode = "FORBIDDEN_ROLE"
) {
  if (allowedRoles.includes(context.role)) return null;
  return forbiddenResponse(errorCode, `Role "${context.role}" is not allowed.`);
}

// Location-based access control
export function assertLocationAccess(
  context: AuthContext,
  targetLocationId: string | null
) {
  if (isAdmin(context)) return null;  // Admins bypass location check
  if (!context.locationId) return forbiddenResponse("LOCATION_SCOPE_REQUIRED", ...);
  if (targetLocationId !== context.locationId) return forbiddenResponse("LOCATION_SCOPE_VIOLATION", ...);
  return null;
}

// Convenience: admin or manager
export function canManageInvoiceActions(context: AuthContext) {
  return isAdmin(context) || isManager(context);
}
```

**2. Database layer** (RLS policies):

Even if the application layer fails to check permissions, RLS policies enforce:
- Org isolation on all tables.
- Location isolation on invoice-related tables (admin role bypasses).
- Admin-only writes on `vendor_rules` and `organizations`.

### How Permissions Are Checked in API Routes

Every API route follows the same pattern:

```typescript
export async function POST(request: NextRequest) {
  // Step 1: Authenticate and resolve context
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  // Step 2: Check role (if operation requires specific role)
  const roleError = assertRole(context, ["admin", "manager"]);
  if (roleError) return roleError;

  // Step 3: Fetch resource using RLS-scoped client
  const { data: invoice } = await context.supabase
    .from("invoices").select("*").eq("id", id).single();

  // Step 4: Check location access (if resource is location-scoped)
  const locationError = assertLocationAccess(context, invoice.location_id);
  if (locationError) return locationError;

  // Step 5: Perform operation
  // ...
}
```

---

## Security Boundaries

### Defense in Depth

The system implements multiple layers of security to prevent cross-tenant data access:

```
  Layer 1: Clerk Middleware
  +---------------------------------------------------------+
  |  Unauthenticated requests are rejected (401)            |
  |  File: frontend/src/middleware.ts                        |
  +---------------------------------------------------------+
          |
          v
  Layer 2: Application Auth Context
  +---------------------------------------------------------+
  |  Clerk userId -> app user lookup                        |
  |  No matching user? -> 403 ACCESS_NOT_PROVISIONED        |
  |  Inactive user? -> 403 ACCESS_NOT_PROVISIONED           |
  |  File: frontend/src/lib/authz.ts                        |
  +---------------------------------------------------------+
          |
          v
  Layer 3: Role & Location Checks
  +---------------------------------------------------------+
  |  assertRole() -- operation requires specific role?      |
  |  assertLocationAccess() -- user can reach this data?    |
  |  File: frontend/src/lib/authz.ts                        |
  +---------------------------------------------------------+
          |
          v
  Layer 4: Supabase Client Scoping
  +---------------------------------------------------------+
  |  Supabase client uses anon key + user JWT               |
  |  NOT service role key (which bypasses RLS)              |
  |  File: frontend/src/lib/supabase/server.ts              |
  +---------------------------------------------------------+
          |
          v
  Layer 5: Row-Level Security (RLS)
  +---------------------------------------------------------+
  |  PostgreSQL policies enforce org_id + location match    |
  |  Even a SQL injection through PostgREST cannot          |
  |  access another tenant's data                           |
  |  Files: db/migrations/0003, 0009                        |
  +---------------------------------------------------------+
```

### What Prevents Cross-Tenant Data Access

| Threat | Prevention |
|---|---|
| Unauthenticated request | Clerk middleware rejects with 401 |
| Valid Clerk user, no app user | `requireAuthContext()` returns 403 `ACCESS_NOT_PROVISIONED` |
| User tries to access another org's data | RLS policy `org_id = current_user_org_id()` blocks the query at database level |
| Non-admin tries to access another location | RLS policy `can_access_location(location_id)` returns FALSE; application layer `assertLocationAccess()` returns 403 |
| Forged or expired JWT | Supabase validates JWT signature using the project's JWT secret; Clerk middleware rejects expired sessions |
| Direct database access with anon key (no JWT) | RLS functions return a nil UUID (`00000000-...`) when no JWT is present, matching no rows |
| Service role key leak | Service role key is only used server-side in trusted contexts (webhook handler, admin operations, worker). Never exposed to the browser. `server-only` import guard prevents accidental client-side inclusion. |

### Admin Client Usage

The admin Supabase client (service role key, bypasses RLS) is used in exactly three contexts:

1. **Clerk webhook handler** (`frontend/src/app/api/webhooks/clerk/route.ts`): Must update user records without a user session context since the webhook is triggered by Clerk, not by a logged-in user.

2. **Audit log writes** (`frontend/src/lib/audit-log.ts`): Uses admin client to ensure audit logs are always written, even if the user's RLS policies would prevent it.

3. **Invoice deletion** (`frontend/src/app/api/invoices/[id]/route.ts`): The DELETE operation uses the admin client for the actual deletion after all authorization checks pass with the user's scoped client. This ensures CASCADE deletes work correctly.

The admin client factory enforces server-only usage:

```typescript
import "server-only";  // Build-time guard: fails if imported in client bundle

export function createAdminClient(): SupabaseClient {
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
```

---

## Session Management

### Token Lifecycle

| Aspect | Behavior |
|---|---|
| **Session creation** | Clerk creates a session on successful authentication |
| **JWT template** | Named `supabase`; contains claims: `sub` (Clerk user ID), `org_id`, custom fields |
| **Token retrieval** | `getToken({ template: "supabase" })` with fallback to default JWT |
| **Token caching** | Server-side: `cache()` from React ensures one token fetch per request. Client-side: fetched per Supabase request via custom `fetch` wrapper. |
| **Token refresh** | Managed by Clerk SDK. Server-side: new token per request. Client-side: `useSession()` triggers re-render when session updates. |
| **Token expiry** | Governed by Clerk's session configuration. Short-lived JWTs (typically 60 seconds) are issued and refreshed automatically. |
| **Session termination** | User signs out via Clerk. `user.deleted` webhook sets `is_active = false`. |

### Server-Side Token Flow

```typescript
// Cached per-request to avoid multiple Clerk API calls
const getSupabaseToken = cache(async () => {
  const { getToken } = await auth();
  try {
    return await getToken({ template: "supabase" });
  } catch {
    return getToken();  // Fallback to default JWT
  }
});
```

The `cache()` wrapper (from React) ensures that within a single server-side request, the token is fetched exactly once, even if multiple components or API calls need it.

### Client-Side Token Flow

```typescript
const { session } = useSession();

// Custom fetch function injects fresh token on every Supabase request
fetch: async (url, options = {}) => {
  let clerkToken = await session.getToken({ template: "supabase" });
  headers.set("Authorization", `Bearer ${clerkToken}`);
  return fetch(url, { ...options, headers });
}
```

The client-side Supabase client wraps `fetch` to inject a fresh Clerk JWT on every request. This ensures that even if the session is refreshed mid-usage, the Supabase client always uses a valid, current token.

---

## Key Design Decisions

### 1. Invite-Only User Provisioning

**Decision:** Users must be pre-created in the database before they can authenticate with Clerk.

**Rationale:** II processes financial documents for businesses. Allowing self-registration would create security risks (unauthorized access to organization data) and operational complexity (org assignment, role assignment). The invite-only model ensures every user has a known org, location, and role before they ever touch the system.

**Consequence:** The Clerk `user.created` webhook links identities rather than creating users. If a Clerk user has no matching email in the database, they get a 403.

### 2. JWT Claims for RLS (Not API-Level Filtering Only)

**Decision:** Tenant isolation is enforced at the database level via RLS, not solely through application code.

**Rationale:** Application-level filtering is fragile. A single missed `.eq("org_id", ...)` in a query could leak data. RLS provides a fail-safe: even if the application constructs a query that omits the org filter, the database will not return rows that do not belong to the authenticated user's organization.

### 3. Service Role Key for Workers

**Decision:** The processing worker uses the Supabase service role key (bypasses RLS) rather than impersonating a user.

**Rationale:** The worker is a backend service triggered by Pub/Sub, not by a user session. It needs to write to multiple tables (invoices, line items, processing jobs) across the pipeline without the overhead of obtaining and refreshing user JWTs. The worker receives `org_id` in the Pub/Sub message and uses it as an explicit filter parameter. Since the worker runs in a trusted environment (Cloud Run) and never handles user-facing requests, bypassing RLS is acceptable.

### 4. Separate Clerk Dev/Prod Identity Columns

**Decision:** The `users` table has separate `clerk_dev_id` and `clerk_prod_id` columns rather than a single `external_id`.

**Rationale:** During development, Clerk instances are separate (different user pools, different signing keys). A developer's Clerk ID in the dev environment differs from the same user's ID in production. By maintaining separate columns, the same user record can be linked to both environments without conflicts, enabling seamless development and testing against production-like data.

**Migration:** `0010_clerk_multi_env_identity.up.sql` added the columns and backfilled existing `external_id` values into `clerk_dev_id`.

### 5. Soft Deletion for Users

**Decision:** User deletion from Clerk triggers a soft delete (`is_active = false`) rather than a hard delete.

**Rationale:** Preserves referential integrity for audit logs, invoice `uploaded_by` / `approved_by` references, and other historical records. The `is_active` check in `requireAuthContext()` prevents deactivated users from accessing the system while keeping their records intact for compliance and audit purposes.

### 6. Admin Client for Audit Logs

**Decision:** Audit logs are written using the admin client (bypasses RLS) rather than the user's scoped client.

**Rationale:** Audit log writes must never fail due to RLS restrictions. The audit log insert policy exists for user-scoped reads, but writes must be guaranteed. Using the admin client ensures that audit entries are always created, regardless of the user's RLS context.

### 7. Application-Layer + RLS Double Enforcement

**Decision:** Both the application layer (`assertRole`, `assertLocationAccess`) and RLS policies enforce the same constraints.

**Rationale:** This provides defense in depth. The application layer provides clear, descriptive error messages (e.g., `LOCATION_SCOPE_VIOLATION`). RLS provides a silent safety net that prevents data leaks even if the application layer has bugs. Neither layer alone is sufficient; together they form a robust security model.

---

## Relevant File Index

| File | Purpose |
|---|---|
| `frontend/src/middleware.ts` | Clerk middleware -- route protection |
| `frontend/src/lib/authz.ts` | `requireAuthContext()`, role/location assertions |
| `frontend/src/lib/authz.test.ts` | Unit tests for auth context and assertions |
| `frontend/src/lib/supabase/server.ts` | Server-side Supabase client with Clerk JWT |
| `frontend/src/lib/supabase/client.ts` | Client-side Supabase client with Clerk JWT |
| `frontend/src/lib/supabase/admin.ts` | Admin Supabase client (service role, bypasses RLS) |
| `frontend/src/lib/audit-log.ts` | Audit log writer (uses admin client) |
| `frontend/src/app/api/webhooks/clerk/route.ts` | Clerk webhook handler (user provisioning) |
| `workers/src/repositories/base.py` | Worker Supabase client (service role key) |
| `workers/src/config.py` | Worker configuration including Supabase credentials |
| `db/migrations/0001_mvp_baseline.up.sql` | Base schema: orgs, users, locations, invoices, RLS |
| `db/migrations/0002_add_workers_schema.up.sql` | Email tables, RPCs, initial RLS for email tables |
| `db/migrations/0003_rls_policies.up.sql` | Comprehensive RLS policies with `current_user_org_id()` |
| `db/migrations/0009_location_inbox_and_guardrails.up.sql` | Location-aware RLS with role + location scoping |
| `db/migrations/0010_clerk_multi_env_identity.up.sql` | Multi-environment Clerk identity columns |
| `db/migrations/0011_add_line_items_delete_policy.up.sql` | Missing DELETE policy for line items |
| `docs/permissions-matrix.md` | MVP permissions matrix |
| `docs/architecture/system-overview.md` | System architecture overview |
