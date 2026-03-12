import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

type ProvisionParams = {
  email: string;
  displayName: string;
  clerkUserId: string;
  identityColumn: "clerk_dev_id" | "clerk_prod_id";
};

type ProvisionResult =
  | { orgId: string; locationId: string; userId: string; error: null }
  | { orgId: null; locationId: null; userId: null; error: string };

/**
 * Calls the `provision_new_account` DB function to atomically create
 * an organization, default location, and admin user in a single transaction.
 *
 * Requires a Supabase admin client (service role) since the caller
 * won't have an org_id in their JWT yet.
 */
export async function provisionNewAccount(
  supabase: SupabaseClient,
  params: ProvisionParams
): Promise<ProvisionResult> {
  const { data, error } = await supabase.rpc("provision_new_account", {
    p_email: params.email,
    p_display_name: params.displayName,
    p_clerk_user_id: params.clerkUserId,
    p_identity_column: params.identityColumn,
  });

  if (error) {
    return { orgId: null, locationId: null, userId: null, error: error.message };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.org_id) {
    return {
      orgId: null,
      locationId: null,
      userId: null,
      error: "provision_new_account returned no data",
    };
  }

  return {
    orgId: row.org_id as string,
    locationId: row.location_id as string,
    userId: row.user_id as string,
    error: null,
  };
}
