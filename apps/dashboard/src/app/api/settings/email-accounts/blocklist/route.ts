import { NextRequest, NextResponse } from "next/server";
import { assertRole, requireAuthContext } from "@/lib/auth/authz";

/**
 * GET /api/settings/email-accounts/blocklist — list blocklist entries.
 */
export async function GET() {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  const roleError = assertRole(context, ["admin", "manager"]);
  if (roleError) return roleError;

  const { data, error } = await context.supabase
    .from("email_blocklist")
    .select("*")
    .eq("org_id", context.orgId)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json(
      { error: { message: `Failed to fetch blocklist: ${error.message}` } },
      { status: 500 },
    );
  }

  return NextResponse.json({ data: data ?? [] });
}

/**
 * POST /api/settings/email-accounts/blocklist — create a blocklist entry.
 * Body: { type: "email" | "domain", value: string }
 */
export async function POST(request: NextRequest) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  const roleError = assertRole(context, ["admin", "manager"]);
  if (roleError) return roleError;

  let body: { type?: string; value?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: { message: "Invalid JSON body" } },
      { status: 400 },
    );
  }

  const { type, value } = body;
  if (!type || !["email", "domain"].includes(type)) {
    return NextResponse.json(
      { error: { message: "type must be 'email' or 'domain'" } },
      { status: 400 },
    );
  }

  if (!value || typeof value !== "string" || value.trim().length === 0) {
    return NextResponse.json(
      { error: { message: "value is required" } },
      { status: 400 },
    );
  }

  const normalizedValue = value.toLowerCase().trim();

  const { data, error } = await context.supabase
    .from("email_blocklist")
    .upsert(
      {
        org_id: context.orgId,
        type,
        value: normalizedValue,
        created_by: context.appUserId,
      },
      { onConflict: "org_id,type,value" },
    )
    .select("*")
    .single();

  if (error) {
    return NextResponse.json(
      { error: { message: `Failed to create: ${error.message}` } },
      { status: 500 },
    );
  }

  return NextResponse.json(data, { status: 201 });
}

/**
 * DELETE /api/settings/email-accounts/blocklist — delete a blocklist entry.
 * Query param: ?id=<uuid>
 */
export async function DELETE(request: NextRequest) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  const roleError = assertRole(context, ["admin", "manager"]);
  if (roleError) return roleError;

  const id = request.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json(
      { error: { message: "id query param is required" } },
      { status: 400 },
    );
  }

  const { error } = await context.supabase
    .from("email_blocklist")
    .delete()
    .eq("id", id)
    .eq("org_id", context.orgId);

  if (error) {
    return NextResponse.json(
      { error: { message: `Failed to delete: ${error.message}` } },
      { status: 500 },
    );
  }

  return NextResponse.json({ deleted: true });
}
