import { NextRequest, NextResponse } from "next/server";
import { assertRole, requireAuthContext } from "@/lib/authz";
import { writeAuditLog } from "@/lib/audit-log";

export async function GET() {
  const authResult = await requireAuthContext();
  if (authResult.error) {
    return authResult.error;
  }
  const { context } = authResult;

  const roleError = assertRole(context, ["admin", "manager"]);
  if (roleError) {
    return roleError;
  }

  const { data: rules, error } = await context.supabase
    .from("vendor_rules")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json(
      { error: `Failed to fetch vendor rules: ${error.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json(rules);
}

export async function POST(request: NextRequest) {
  const authResult = await requireAuthContext();
  if (authResult.error) {
    return authResult.error;
  }
  const { context } = authResult;

  const roleError = assertRole(context, ["admin", "manager"]);
  if (roleError) {
    return roleError;
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const vendorName = body.vendor_name;
  const category = body.category;

  if (!vendorName || typeof vendorName !== "string" || vendorName.trim() === "") {
    return NextResponse.json(
      { error: "vendor_name is required and must be a non-empty string" },
      { status: 400 }
    );
  }

  if (!category || typeof category !== "string" || category.trim() === "") {
    return NextResponse.json(
      { error: "category is required and must be a non-empty string" },
      { status: 400 }
    );
  }

  const insertPayload: Record<string, unknown> = {
    org_id: context.orgId,
    vendor_name: vendorName.trim(),
    is_active: body.is_active !== undefined ? Boolean(body.is_active) : true,
    field_mappings: body.field_mappings ?? {},
    category_overrides: body.category_overrides ?? { default: category.trim() },
    approved_emails: Array.isArray(body.approved_emails) ? body.approved_emails : [],
  };

  const { data: rule, error: insertError } = await context.supabase
    .from("vendor_rules")
    .insert(insertPayload)
    .select("*")
    .single();

  if (insertError || !rule) {
    return NextResponse.json(
      { error: `Failed to create vendor rule: ${insertError?.message}` },
      { status: 500 }
    );
  }

  await writeAuditLog({
    context,
    action: "vendor_rule_created",
    resourceType: "vendor_rule",
    resourceId: rule.id as string,
    changes: {
      vendor_name: rule.vendor_name,
      is_active: rule.is_active,
    },
  });

  return NextResponse.json(rule, { status: 201 });
}
