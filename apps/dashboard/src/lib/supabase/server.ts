import "server-only";

import { auth } from "@clerk/nextjs/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cache } from "react";
import { getSupabaseUrl, getSupabasePublishableKey } from "@/lib/supabase/runtime-config";

/**
 * When the dashboard runs against a local Supabase container, the Clerk
 * "supabase" JWT template is signed with the Clerk dashboard's configured
 * secret (typically the staging project's GOTRUE_JWT_SECRET). Local Supabase
 * uses its own JWT secret and rejects Clerk-signed JWTs with "No suitable
 * key or wrong key type".
 *
 * For local development we bypass Clerk-JWT auth entirely and use the
 * service_role key as both apikey and Authorization. Scoping still works
 * because `requireAuthContext()` resolves the user row by Clerk user_id
 * and explicitly narrows every downstream query by org_id (no RLS reliance).
 */
function isLocalSupabase(url: string): boolean {
  return (
    url.startsWith("http://127.0.0.1") ||
    url.startsWith("http://localhost") ||
    url.startsWith("http://host.docker.internal")
  );
}

/**
 * Get the authenticated Supabase client, cached per-request via React.cache().
 * Ensures getToken() is only called ONCE per request, even when multiple
 * Suspense boundaries each call createServerClient().
 *
 * Staging/prod: Clerk JWT → RLS. Local: service_role (see isLocalSupabase
 * rationale above).
 */
const getOrCreateClient = cache(async (): Promise<SupabaseClient> => {
  const url = getSupabaseUrl();

  if (isLocalSupabase(url)) {
    const serviceRoleKey = process.env.SUPABASE_SECRET_KEY;
    if (!serviceRoleKey) {
      throw new Error(
        "SUPABASE_SECRET_KEY is required when dashboard runs against local Supabase",
      );
    }
    return createClient(url, serviceRoleKey);
  }

  const { getToken } = await auth();
  let token: string | null = null;
  try {
    token = await getToken({ template: "supabase" });
  } catch {
    token = await getToken();
  }

  return createClient(url, getSupabasePublishableKey(), {
    global: {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    },
  });
});

/**
 * Creates an authenticated Supabase client for use in Server Components,
 * Route Handlers, and Server Actions. The Clerk session JWT is passed as
 * the Authorization header so that Supabase RLS policies can verify the
 * requesting user.
 *
 * Cached per-request: multiple calls across Suspense boundaries share the
 * same client and token, avoiding redundant Clerk getToken() calls.
 */
export async function createServerClient(): Promise<SupabaseClient> {
  return getOrCreateClient();
}
