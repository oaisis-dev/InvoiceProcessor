import { createServerClient } from "@/lib/supabase/server";
import type { Organization, VendorRule } from "@/types/database";

/**
 * Fetch the current user's organization settings.
 * Uses the `current_user_org_id()` DB function via a users join to find the org.
 */
export async function getOrgSettings(): Promise<Organization | null> {
  const supabase = await createServerClient();

  // RLS scopes users to the current org; grab the org_id from the first user row,
  // then fetch the organization. This avoids needing RLS on organizations itself.
  const { data: user, error: userError } = await supabase
    .from("users")
    .select("org_id")
    .limit(1)
    .single();

  if (userError || !user) {
    return null;
  }

  const { data, error } = await supabase
    .from("organizations")
    .select("*")
    .eq("id", user.org_id)
    .single();

  if (error) {
    if (error.code === "PGRST116") {
      return null;
    }
    throw new Error(`Failed to fetch org settings: ${error.message}`);
  }

  return data as Organization;
}

/**
 * Fetch all vendor rules for the current org, sorted by vendor name.
 * RLS ensures only the caller's org rows are returned.
 */
export async function getVendorRules(): Promise<VendorRule[]> {
  const supabase = await createServerClient();

  const { data, error } = await supabase
    .from("vendor_rules")
    .select("*")
    .order("vendor_name", { ascending: true });

  if (error) {
    throw new Error(`Failed to fetch vendor rules: ${error.message}`);
  }

  return (data ?? []) as VendorRule[];
}
