import { NextResponse } from "next/server";
import { assertRole, requireAuthContext } from "@/lib/authz";

/**
 * GET /api/settings/email-accounts
 * List connected inboxes for the current org.
 * Owners and managers can read inbox health; tokens are never returned.
 */
export async function GET() {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  const roleError = assertRole(context, ["admin", "manager"]);
  if (roleError) return roleError;

  const { data: currentAccount, error } = await context.supabase
    .from("email_accounts")
    .select(
      "id, org_id, location_id, provider, email_address, token_expires_at, subject_filter, is_active, last_polled_at, last_verified_at, last_verification_status, last_verification_error, last_error, consecutive_failures, disconnected_at, created_at, updated_at, location:locations(id, name, is_default)"
    )
    .eq("org_id", context.orgId)
    .order("is_active", { ascending: false })
    .order("updated_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: { message: `Failed to fetch email accounts: ${error.message}` } },
      { status: 500 }
    );
  }

  return NextResponse.json({ accounts: currentAccount ? [currentAccount] : [] });
}
