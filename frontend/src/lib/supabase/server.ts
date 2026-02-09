import "server-only";

import { auth } from "@clerk/nextjs/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Creates an authenticated Supabase client for use in Server Components,
 * Route Handlers, and Server Actions. The Clerk session JWT is passed
 * as the Authorization header so that Supabase RLS policies can verify
 * the requesting user.
 *
 * Usage:
 * ```ts
 * const supabase = await createServerClient();
 * const { data } = await supabase.from("invoices").select("*");
 * ```
 */
export async function createServerClient(): Promise<SupabaseClient> {
  const { getToken } = await auth();

  const token = await getToken({ template: "supabase" });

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
