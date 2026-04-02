/**
 * Hono middleware for Clerk JWT verification (org user auth).
 * Uses jose library for RS256 JWKS verification.
 * Supports multi-domain Clerk (comma-separated CLERK_DOMAIN env).
 */

import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import type { Context, MiddlewareHandler } from "hono";
import type { OrgAuthContext } from "./types.js";

// Module-level JWKS key sets -- initialized lazily on first use.
let jwksSets: ReturnType<typeof createRemoteJWKSet>[] | null = null;

function getJwksSets(): ReturnType<typeof createRemoteJWKSet>[] {
  if (jwksSets === null) {
    const clerkDomainRaw = process.env.CLERK_DOMAIN ?? "";
    const domains = clerkDomainRaw
      .split(",")
      .map((d) => d.trim())
      .filter(Boolean);
    if (domains.length === 0) {
      throw new Error("Auth not configured: set CLERK_DOMAIN");
    }
    jwksSets = domains.map((domain) =>
      createRemoteJWKSet(
        new URL(`https://${domain}/.well-known/jwks.json`),
      ),
    );
  }
  return jwksSets;
}

function extractBearerToken(c: Context): string {
  const authHeader = c.req.header("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    throw new Error("Missing or invalid Authorization header");
  }
  return authHeader.slice(7);
}

/**
 * Hono middleware that verifies Clerk JWT and sets OrgAuthContext on the context.
 * Access via `c.get("auth")` in route handlers.
 */
export function clerkAuth(): MiddlewareHandler {
  return async (c, next) => {
    let token: string;
    try {
      token = extractBearerToken(c);
    } catch {
      return c.json({ error: "Missing or invalid Authorization header" }, 401);
    }

    const skipVerification =
      (process.env.UNSAFE_SKIP_JWT_VERIFICATION ?? "").toLowerCase() ===
      "true";

    let claims: JWTPayload;

    try {
      if (skipVerification) {
        // Decode without verification (dev only)
        const parts = token.split(".");
        if (parts.length !== 3) throw new Error("Invalid token format");
        const payload = JSON.parse(
          Buffer.from(parts[1]!, "base64url").toString("utf-8"),
        );
        claims = payload as JWTPayload;
      } else {
        const sets = getJwksSets();
        let lastError: Error | null = null;
        let verified = false;

        for (const jwks of sets) {
          try {
            const result = await jwtVerify(token, jwks, {
              algorithms: ["RS256"],
            });
            claims = result.payload;
            verified = true;
            break;
          } catch (e) {
            lastError = e as Error;
          }
        }

        if (!verified) {
          throw lastError ?? new Error("No JWKS clients could verify the token");
        }

        claims = claims!;
      }
    } catch (e) {
      return c.json({ error: `Invalid token: ${e}` }, 401);
    }

    // Validate authorized parties (azp)
    const authorizedPartiesStr =
      process.env.CLERK_AUTHORIZED_PARTIES ?? "";
    if (authorizedPartiesStr) {
      const authorizedParties = authorizedPartiesStr
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      const azp = claims.azp as string | undefined;
      if (azp && authorizedParties.length > 0 && !authorizedParties.includes(azp)) {
        return c.json({ error: "Unauthorized party" }, 401);
      }
    }

    const clerkUserId = claims.sub;
    if (!clerkUserId) {
      return c.json(
        { error: "Missing user_id (sub) in token" },
        401,
      );
    }

    // Prefer internal user UUID from X-User-Id header; fall back to JWT sub
    const userId = c.req.header("X-User-Id") ?? clerkUserId;

    // Prefer org_id from JWT claims; fall back to X-Org-Id header
    const orgId =
      (claims.org_id as string) ?? c.req.header("X-Org-Id") ?? null;
    const role =
      (claims.role as string) ??
      c.req.header("X-User-Role") ??
      "staff";

    if (!orgId) {
      return c.json(
        { error: "Missing org_id in token or X-Org-Id header" },
        401,
      );
    }

    const authContext: OrgAuthContext = {
      org_id: orgId,
      user_id: userId,
      role,
    };

    c.set("auth", authContext);
    await next();
  };
}
