/**
 * Edge-compatible auth utilities.
 * This module can be imported from middleware (Edge runtime).
 * For server-only utilities (cookies), use @/lib/auth instead.
 */
import { SignJWT, jwtVerify } from "jose";

export const AUTH_COOKIE_NAME = "admin_session";

/**
 * Fail-closed session secret. In production a missing/empty AUTH_SECRET throws
 * rather than falling back to a known hardcoded value (which would let anyone
 * mint valid admin sessions). Only non-production keeps a dev fallback so local
 * runs work. Resolved lazily + cached so the throw fires at first use (request
 * time), never at import/build time — a build without the runtime secret injected
 * must not crash.
 */
let cachedSecret: Uint8Array | null = null;
function getSecret(): Uint8Array {
  if (cachedSecret) return cachedSecret;
  const secret = process.env.AUTH_SECRET;
  if (secret) {
    cachedSecret = new TextEncoder().encode(secret);
    return cachedSecret;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "AUTH_SECRET is required in production; refusing to fall back to a known dev secret."
    );
  }
  cachedSecret = new TextEncoder().encode("dev-secret-change-in-production");
  return cachedSecret;
}

export type SessionPayload = {
  email: string;
  permissions: string[];
};

export async function createSessionToken(
  email: string,
  permissions: string[]
): Promise<string> {
  return new SignJWT({ email, permissions })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("8h")
    .sign(getSecret());
}

export async function verifySessionToken(
  token: string
): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret());
    return {
      email: payload.email as string,
      permissions: payload.permissions as string[],
    };
  } catch {
    return null;
  }
}
