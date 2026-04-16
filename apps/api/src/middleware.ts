/**
 * Auth middleware for InvoiceProcessor routes.
 * Wraps @invoiceprocessor/shared auth middleware, mapping snake_case → camelCase
 * to match the route-layer conventions (orgId, userId, adminId, etc.).
 */

import type { MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import {
  clerkAuth as sharedClerkAuth,
  adminAuthWithPermissions as sharedAdminAuthWithPermissions,
  PlatformAdminRepository,
  SupabaseClientManager,
} from "@invoiceprocessor/shared";
import type { InvoiceProcessorEnv } from "./types";

// Shared DB instance for admin auth (avoids creating a new connection per request)
let _adminDb: SupabaseClientManager | null = null;
function getAdminDb(): SupabaseClientManager {
  if (!_adminDb) {
    _adminDb = new SupabaseClientManager(
      process.env.SUPABASE_URL ?? "",
      process.env.SUPABASE_SECRET_KEY ?? "",
    );
  }
  return _adminDb;
}

/**
 * Org auth middleware — verifies Clerk JWT and sets camelCase OrgAuthContext.
 * Access via `c.get("auth")` → `{ orgId, userId }`.
 */
const _clerkHandler = sharedClerkAuth();

export const clerkAuth: MiddlewareHandler<InvoiceProcessorEnv> = async (c, next) => {
  // Run the shared middleware — if auth fails it returns a Response (401)
  const response = await _clerkHandler(c, async () => {
    // Auth succeeded — map snake_case → camelCase for route handlers
    const shared = c.get("auth") as unknown as { org_id: string; user_id: string; role: string };
    c.set("auth", {
      orgId: shared.org_id,
      userId: shared.user_id,
    });
    await next();
  });

  // If the shared middleware returned a response (e.g. 401), propagate it
  if (response) return response;
};

/**
 * Admin auth middleware — verifies admin JWT + loads permissions from DB.
 * Sets camelCase AdminAuthContext via `c.get("adminAuth")`.
 */
export const adminAuth: MiddlewareHandler<InvoiceProcessorEnv> = async (c, next) => {
  const handler = sharedAdminAuthWithPermissions(
    () => new PlatformAdminRepository(getAdminDb()),
  );

  const response = await handler(c, async () => {
    // Auth succeeded — map snake_case → camelCase
    const shared = c.get("adminAuth") as unknown as {
      admin_id: string;
      email: string;
      display_name?: string | null;
      permissions: string[];
    };
    c.set("adminAuth", {
      adminId: shared.admin_id,
      email: shared.email,
      displayName: shared.display_name ?? null,
      permissions: shared.permissions,
    });
    await next();
  });

  if (response) return response;
};

/**
 * Permission check helper for admin routes.
 * Throws 403 if the admin lacks the required permission.
 * `manage_platform` acts as superadmin.
 */
export function checkPermission(
  ctx: { permissions: string[] },
  permission: string,
): void {
  if (
    !ctx.permissions.includes(permission) &&
    !ctx.permissions.includes("manage_platform")
  ) {
    throw new HTTPException(403, {
      message: `Missing permission: ${permission}`,
    });
  }
}

/**
 * Internal API key middleware — verifies X-Internal-Key header for service-to-service calls.
 */
export const requireInternalKey: MiddlewareHandler<InvoiceProcessorEnv> = async (c, next) => {
  const expected = process.env.INTERNAL_API_KEY ?? "";
  if (!expected) {
    throw new HTTPException(500, { message: "INTERNAL_API_KEY not configured" });
  }
  const provided = c.req.header("X-Internal-Key") ?? "";
  if (provided !== expected) {
    throw new HTTPException(401, { message: "Invalid internal key" });
  }
  await next();
};
