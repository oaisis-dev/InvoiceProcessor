import { NextRequest, NextResponse } from "next/server";
import { assertRole, requireAuthContext } from "@/lib/authz";
import { writeAuditLog } from "@/lib/audit-log";

type RouteParams = { params: Promise<{ id: string }> };

/**
 * PUT /api/settings/email-accounts/[id]
 * Update email account configuration (subject_filter, location_id, is_active).
 * Admin only. Never touches encrypted tokens.
 */
export async function PUT(request: NextRequest, props: RouteParams) {
  const { id } = await props.params;

  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  const roleError = assertRole(context, ["admin"]);
  if (roleError) return roleError;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: { message: "Invalid JSON body" } },
      { status: 400 }
    );
  }

  // Only allow safe fields to be updated
  const updates: Record<string, unknown> = {};

  if ("subject_filter" in body) {
    if (typeof body.subject_filter !== "string") {
      return NextResponse.json(
        { error: { message: "subject_filter must be a string" } },
        { status: 400 }
      );
    }
    updates.subject_filter = body.subject_filter.trim() || "Invoice Upload";
  }

  if ("is_active" in body) {
    if (typeof body.is_active !== "boolean") {
      return NextResponse.json(
        { error: { message: "is_active must be a boolean" } },
        { status: 400 }
      );
    }
    updates.is_active = body.is_active;
  }

  if ("location_id" in body) {
    const locationId = body.location_id;
    if (locationId !== null && typeof locationId !== "string") {
      return NextResponse.json(
        { error: { message: "location_id must be a string or null" } },
        { status: 400 }
      );
    }
    if (typeof locationId === "string") {
      const { data: loc } = await context.supabase
        .from("locations")
        .select("id")
        .eq("id", locationId)
        .eq("org_id", context.orgId)
        .maybeSingle();
      if (!loc) {
        return NextResponse.json(
          { error: { message: "Invalid location_id" } },
          { status: 400 }
        );
      }
    }
    updates.location_id = locationId;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { error: { message: "No valid fields to update" } },
      { status: 400 }
    );
  }

  updates.updated_at = new Date().toISOString();

  const { data: updated, error: updateError } = await context.supabase
    .from("email_accounts")
    .update(updates)
    .eq("id", id)
    .eq("org_id", context.orgId)
    .select(
      "id, org_id, location_id, provider, email_address, token_expires_at, subject_filter, is_active, last_polled_at, last_error, consecutive_failures, created_at, updated_at"
    )
    .maybeSingle();

  if (updateError) {
    return NextResponse.json(
      { error: { message: `Update failed: ${updateError.message}` } },
      { status: 500 }
    );
  }

  if (!updated) {
    return NextResponse.json(
      { error: { message: "Email account not found" } },
      { status: 404 }
    );
  }

  await writeAuditLog({
    context,
    action: "email_account_updated",
    resourceType: "email_account",
    resourceId: id,
    changes: { updated_fields: Object.keys(updates).filter((k) => k !== "updated_at") },
  });

  return NextResponse.json({ account: updated });
}

/**
 * DELETE /api/settings/email-accounts/[id]
 * Disconnect an email account — deletes the row (and its encrypted tokens).
 * Admin only.
 */
export async function DELETE(_request: NextRequest, props: RouteParams) {
  const { id } = await props.params;

  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  const roleError = assertRole(context, ["admin"]);
  if (roleError) return roleError;

  // Fetch the account first for the audit log
  const { data: account } = await context.supabase
    .from("email_accounts")
    .select("id, email_address, provider")
    .eq("id", id)
    .eq("org_id", context.orgId)
    .maybeSingle();

  if (!account) {
    return NextResponse.json(
      { error: { message: "Email account not found" } },
      { status: 404 }
    );
  }

  const { error: deleteError } = await context.supabase
    .from("email_accounts")
    .delete()
    .eq("id", id)
    .eq("org_id", context.orgId);

  if (deleteError) {
    return NextResponse.json(
      { error: { message: `Delete failed: ${deleteError.message}` } },
      { status: 500 }
    );
  }

  await writeAuditLog({
    context,
    action: "email_account_disconnected",
    resourceType: "email_account",
    resourceId: id,
    changes: {
      email_address: (account as Record<string, unknown>).email_address,
      provider: (account as Record<string, unknown>).provider,
    },
  });

  return new NextResponse(null, { status: 204 });
}
