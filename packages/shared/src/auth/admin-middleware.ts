/**
 * Hono middleware for admin HS256 JWT verification.
 * Supports basic admin auth and admin auth with permissions from platform_admins table.
 */

import { jwtVerify } from "jose";
import type { Context, MiddlewareHandler } from "hono";
import type { PlatformAdminRepository } from "../repositories/admin/platform-admin-repo.js";
import type { AdminAuthContext } from "./types.js";

function extractBearerToken(c: Context): string {
  const authHeader = c.req.header("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    throw new Error("Missing or invalid Authorization header");
  }
  return authHeader.slice(7);
}

/**
 * Hono middleware that verifies admin session JWT (HS256).
 * Sets AdminAuthContext on context via `c.get("adminAuth")`.
 */
export function adminAuth(): MiddlewareHandler {
  return async (c, next) => {
    let token: string;
    try {
      token = extractBearerToken(c);
    } catch {
      return c.json(
        { error: "Missing or invalid Authorization header" },
        401,
      );
    }

    const adminSecret = process.env.ADMIN_JWT_SECRET ?? "";
    if (!adminSecret) {
      return c.json({ error: "Admin auth not configured" }, 500);
    }

    try {
      const secret = new TextEncoder().encode(adminSecret);
      const { payload } = await jwtVerify(token, secret, {
        algorithms: ["HS256"],
      });

      const authContext: AdminAuthContext = {
        admin_id: (payload.admin_id as string) ?? "",
        email: (payload.email as string) ?? "",
        permissions: [],
      };

      c.set("adminAuth", authContext);
      await next();
    } catch (e) {
      return c.json({ error: `Invalid admin token: ${e}` }, 401);
    }
  };
}

/**
 * Hono middleware that verifies admin JWT and loads permissions from platform_admins table.
 * Requires `db` to be set on the Hono context (or passed via factory).
 * Sets enriched AdminAuthContext on context via `c.get("adminAuth")`.
 */
export function adminAuthWithPermissions(
  getRepo: (c: Context) => PlatformAdminRepository,
): MiddlewareHandler {
  return async (c, next) => {
    let token: string;
    try {
      token = extractBearerToken(c);
    } catch {
      return c.json(
        { error: "Missing or invalid Authorization header" },
        401,
      );
    }

    const adminSecret = process.env.ADMIN_JWT_SECRET ?? "";
    if (!adminSecret) {
      return c.json({ error: "Admin auth not configured" }, 500);
    }

    let payload: Record<string, unknown>;
    try {
      const secret = new TextEncoder().encode(adminSecret);
      const result = await jwtVerify(token, secret, {
        algorithms: ["HS256"],
      });
      payload = result.payload as Record<string, unknown>;
    } catch (e) {
      return c.json({ error: `Invalid admin token: ${e}` }, 401);
    }

    const email = (payload.email as string) ?? "";
    const repo = getRepo(c);
    const admin = await repo.getByEmail(email);

    if (!admin || !admin.is_active) {
      return c.json({ error: "Not an active platform admin" }, 403);
    }

    const authContext: AdminAuthContext = {
      admin_id: admin.id as string,
      email: admin.email as string,
      display_name: (admin.display_name as string) ?? null,
      permissions: (admin.permissions as string[]) ?? [],
    };

    c.set("adminAuth", authContext);
    await next();
  };
}

/**
 * Check if admin has a specific permission.
 * `manage_platform` acts as superadmin and satisfies any permission check.
 */
export function checkPermission(
  ctx: AdminAuthContext,
  perm: string,
): void {
  if (
    !ctx.permissions.includes(perm) &&
    !ctx.permissions.includes("manage_platform")
  ) {
    throw new Error(`Missing permission: ${perm}`);
  }
}
