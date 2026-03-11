import { NextResponse } from "next/server";
import { assertRole, requireAuthContext } from "@/lib/authz";

/**
 * GET /api/settings/email-accounts
 * List all connected email accounts for the current org.
 * Admin only — tokens are never returned to the frontend.
 */
export async function GET() {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  const roleError = assertRole(context, ["admin"]);
  if (roleError) return roleError;

  const { data: accounts, error } = await context.supabase
    .from("email_accounts")
    .select(
      "id, org_id, location_id, provider, email_address, token_expires_at, subject_filter, is_active, last_polled_at, last_error, consecutive_failures, created_at, updated_at"
    )
    .eq("org_id", context.orgId)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json(
      { error: { message: `Failed to fetch email accounts: ${error.message}` } },
      { status: 500 }
    );
  }

  return NextResponse.json({ accounts: accounts ?? [] });
}
