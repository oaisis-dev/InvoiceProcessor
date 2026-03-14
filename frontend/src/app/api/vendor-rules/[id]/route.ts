import { NextRequest, NextResponse } from "next/server";
import { assertRole, requireAuthContext } from "@/lib/authz";
import { writeAuditLog } from "@/lib/audit-log";

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireAuthContext();
  if (authResult.error) {
    return authResult.error;
  }
  const { context } = authResult;

  const roleError = assertRole(context, ["admin", "manager"]);
  if (roleError) {
    return roleError;
  }

  const { id } = await params;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { data: existing, error: fetchError } = await context.supabase
    .from("vendor_rules")
    .select("id, vendor_name, is_active")
    .eq("id", id)
    .single();

  if (fetchError || !existing) {
    return NextResponse.json(
      { error: "Vendor rule not found" },
      { status: 404 }
    );
  }

  const allowedFields = [
    "vendor_name",
    "is_active",
    "field_mappings",
    "category_overrides",
    "approved_emails",
  ] as const;

  const updates: Record<string, unknown> = {};
  for (const field of allowedFields) {
    if (field in body) {
      updates[field] = body[field];
    }
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { error: "No valid fields to update" },
      { status: 400 }
    );
  }

  const { data: updated, error: updateError } = await context.supabase
    .from("vendor_rules")
    .update(updates)
    .eq("id", id)
    .select("*")
    .single();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: `Failed to update vendor rule: ${updateError?.message}` },
      { status: 500 }
    );
  }

  await writeAuditLog({
    context,
    action: "vendor_rule_updated",
    resourceType: "vendor_rule",
    resourceId: id,
    changes: {
      previous_vendor_name: existing.vendor_name,
      updated_fields: Object.keys(updates),
    },
  });

  return NextResponse.json(updated);
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireAuthContext();
  if (authResult.error) {
    return authResult.error;
  }
  const { context } = authResult;

  const roleError = assertRole(context, ["admin", "manager"]);
  if (roleError) {
    return roleError;
  }

  const { id } = await params;
  const { data: existing, error: fetchError } = await context.supabase
    .from("vendor_rules")
    .select("id, vendor_name")
    .eq("id", id)
    .single();

  if (fetchError || !existing) {
    return NextResponse.json(
      { error: "Vendor rule not found" },
      { status: 404 }
    );
  }

  const { error: deleteError } = await context.supabase
    .from("vendor_rules")
    .delete()
    .eq("id", id);

  if (deleteError) {
    return NextResponse.json(
      { error: `Failed to delete vendor rule: ${deleteError.message}` },
      { status: 500 }
    );
  }

  await writeAuditLog({
    context,
    action: "vendor_rule_deleted",
    resourceType: "vendor_rule",
    resourceId: id,
    changes: {
      vendor_name: existing.vendor_name,
    },
  });

  return NextResponse.json({ success: true }, { status: 200 });
}
