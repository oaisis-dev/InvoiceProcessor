import "server-only";

import { auth } from "@clerk/nextjs/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cache } from "react";
import { getSupabaseUrl, getSupabasePublishableKey } from "@/lib/supabase/runtime-config";

const getSupabaseToken = cache(async () => {
  const { getToken } = await auth();
  try {
    return await getToken({ template: "supabase" });
  } catch {
    // Fallback: use default JWT if "supabase" template is not configured in Clerk
    return getToken();
  }
});

/**
 * When the dashboard runs against a local Supabase container, the Clerk
 * "supabase" JWT template is signed with the Clerk dashboard's configured
 * secret (typically the staging project's GOTRUE_JWT_SECRET). Local
 * Supabase uses its own JWT secret and rejects Clerk-signed JWTs with
 * "No suitable key or wrong key type".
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
 * Creates an authenticated Supabase client for Server Components, Route
 * Handlers, and Server Actions. Staging/prod: Clerk JWT → RLS. Local:
 * service_role (see `isLocalSupabase` rationale above).
 */
export async function createServerClient(): Promise<SupabaseClient> {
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

  const token = await getSupabaseToken();
  return createClient(url, getSupabasePublishableKey(), {
    global: {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    },
  });
}
