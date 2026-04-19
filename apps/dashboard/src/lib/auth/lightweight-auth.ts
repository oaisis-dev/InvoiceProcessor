/**
 * Lightweight auth context for read-heavy API routes.
 *
 * Uses auth() (local session check) + admin client (no Clerk token exchange)
 * instead of requireAuthContext() which calls createServerClient() → getToken().
 * Saves ~150-300ms per request.
 */

import "server-only";

import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { SupabaseClient } from "@supabase/supabase-js";

export type LightAuthContext = {
  clerkUserId: string;
  appUserId: string;
  orgId: string;
  role: "admin" | "manager" | "staff";
  locationId: string | null;
  supabase: SupabaseClient;
};

type LightAuthResult =
  | { context: LightAuthContext; error: null }
  | { context: null; error: NextResponse };

export async function requireLightAuthContext(): Promise<LightAuthResult> {
  const { userId } = await auth();
  if (!userId) {
    return {
      context: null,
      error: NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Unauthorized" } },
        { status: 401 },
      ),
    };
  }

  const supabase = createAdminClient();
  const { data: user, error } = await supabase
    .from("users")
    .select("id, org_id, role, location_id, is_active")
    .or(`external_id.eq.${userId},clerk_dev_id.eq.${userId},clerk_prod_id.eq.${userId}`)
    .maybeSingle();

  if (error || !user || !user.is_active) {
    return {
      context: null,
      error: NextResponse.json(
        { error: { code: "ACCESS_NOT_PROVISIONED", message: "Access not provisioned" } },
        { status: 403 },
      ),
    };
  }

  return {
    context: {
      clerkUserId: userId,
      appUserId: user.id as string,
      orgId: user.org_id as string,
      role: (user.role as "admin" | "manager" | "staff") ?? "staff",
      locationId: (user.location_id as string | null) ?? null,
      supabase,
    },
    error: null,
  };
}
