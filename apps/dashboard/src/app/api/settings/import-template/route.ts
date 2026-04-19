import { NextRequest, NextResponse } from "next/server";
import { requireAuthContext, assertRole } from "@/lib/auth/authz";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  parseTemplateHeaders,
  matchHeaderToFieldKey,
} from "@/lib/export/parse-template-headers";

/**
 * POST /api/settings/import-template
 * Upload an XLSX file, parse its headers, and save them as org_canonical_fields.
 */
export async function POST(request: NextRequest) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  const roleError = assertRole(context, ["admin", "manager"]);
  if (roleError) return roleError;

  const formData = await request.formData();
  const file = formData.get("file") as File | null;

  if (!file) {
    return NextResponse.json(
      { error: "No file uploaded" },
      { status: 400 },
    );
  }

  if (!file.name.match(/\.xlsx?$/i)) {
    return NextResponse.json(
      { error: "Only .xlsx and .xls files are supported" },
      { status: 400 },
    );
  }

  const buffer = await file.arrayBuffer();
  const headers = await parseTemplateHeaders(buffer);

  if (headers.length === 0) {
    return NextResponse.json(
      { error: "No headers found in the first row of the first sheet" },
      { status: 400 },
    );
  }

  // Build canonical field entries
  const fields = headers.map((h, idx) => {
    const matchedKey = matchHeaderToFieldKey(h.header);
    return {
      org_id: context.orgId,
      field_key: matchedKey ?? h.header.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
      display_name: h.header,
      section_type: idx < Math.ceil(headers.length / 2) ? "header" : "summary",
      value_type_code: h.detectedType,
      sort_order: idx,
      is_active: true,
      show_in_export: true,
    };
  });

  // Upsert into org_canonical_fields
  const supabase = createAdminClient();

  // Clear existing org fields first, then insert new ones
  await supabase
    .from("org_canonical_fields")
    .delete()
    .eq("org_id", context.orgId);

  const { error: insertError } = await supabase
    .from("org_canonical_fields")
    .insert(fields);

  if (insertError) {
    return NextResponse.json(
      { error: `Failed to save template: ${insertError.message}` },
      { status: 500 },
    );
  }

  return NextResponse.json({
    success: true,
    fields: fields.map((f) => ({
      field_key: f.field_key,
      display_name: f.display_name,
      value_type_code: f.value_type_code,
      matched: !!matchHeaderToFieldKey(f.display_name),
    })),
    total: fields.length,
    matched: fields.filter((f) => matchHeaderToFieldKey(f.display_name)).length,
  });
}
