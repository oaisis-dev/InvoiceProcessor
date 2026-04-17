import "server-only";

import { auth } from "@clerk/nextjs/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cache } from "react";
import { getSupabaseUrl, getSupabasePublishableKey } from "@/lib/supabase/runtime-config";

/**
 * Get the authenticated Supabase client, cached per-request via React.cache().
 * This ensures getToken() is only called ONCE per request, even when
 * multiple Suspense boundaries each call createServerClient().
 */
const getOrCreateClient = cache(async (): Promise<SupabaseClient> => {
  const { getToken } = await auth();

  let token: string | null = null;
  try {
    token = await getToken({ template: "supabase" });
  } catch {
    token = await getToken();
  }

  return createClient(
    getSupabaseUrl(),
    getSupabasePublishableKey(),
    {
      global: {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      },
    }
  );
});

/**
 * Creates an authenticated Supabase client for use in Server Components,
 * Route Handlers, and Server Actions. The Clerk session JWT is passed
 * as the Authorization header so that Supabase RLS policies can verify
 * the requesting user.
 *
 * Cached per-request: multiple calls across Suspense boundaries share
 * the same client and token, avoiding redundant Clerk getToken() calls.
 */
export async function createServerClient(): Promise<SupabaseClient> {
  return getOrCreateClient();
}
