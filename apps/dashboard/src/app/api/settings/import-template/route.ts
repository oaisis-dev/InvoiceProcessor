import { NextRequest, NextResponse } from "next/server";
import { requireAuthContext, assertRole } from "@/lib/auth/authz";
import { appendActivityEvent } from "@/lib/api/activity-events";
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

  const supabase = createAdminClient();

  // Look up value_type_id UUIDs from canonical_value_types
  const { data: valueTypes } = await supabase
    .from("canonical_value_types")
    .select("id, code");

  const typeCodeToId = new Map<string, string>();
  for (const vt of (valueTypes ?? [])) {
    typeCodeToId.set(vt.code as string, vt.id as string);
  }

  // Default to "string" type if detected type doesn't match
  const stringTypeId = typeCodeToId.get("string");
  if (!stringTypeId) {
    return NextResponse.json(
      { error: "System value types not configured. Please contact support." },
      { status: 500 },
    );
  }

  // Determine section type based on matched field key
  const LINE_ITEM_KEYS = new Set([
    "description", "item_code", "quantity", "unit_price", "extended_price",
    "unit", "category", "account", "sub_account", "tax_amount",
  ]);
  const SUMMARY_KEYS = new Set([
    "total_amount", "subtotal_amount", "tax_amount", "tax_rate",
    "freight_amount", "shipping_amount", "discount_amount",
  ]);

  function inferSectionType(fieldKey: string): "header" | "summary" | "line_item" {
    if (LINE_ITEM_KEYS.has(fieldKey)) return "line_item";
    if (SUMMARY_KEYS.has(fieldKey)) return "summary";
    return "header";
  }

  // Build canonical field entries
  const fields = headers.map((h, idx) => {
    const matchedKey = matchHeaderToFieldKey(h.header);
    const fieldKey = matchedKey ?? h.header.toLowerCase().replace(/[^a-z0-9]+/g, "_");
    const valueTypeId = typeCodeToId.get(h.detectedType) ?? stringTypeId;
    return {
      org_id: context.orgId,
      field_key: fieldKey,
      display_name: h.header,
      section_type: inferSectionType(fieldKey),
      value_type_id: valueTypeId,
      sort_order: idx,
      is_active: true,
      show_in_export: true,
      show_in_review: true,
    };
  });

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

  // Auto-create term mappings for matched fields so OCR data flows into them.
  // Get the newly inserted field IDs for creating mappings.
  const { data: insertedFields } = await supabase
    .from("org_canonical_fields")
    .select("id, field_key, display_name")
    .eq("org_id", context.orgId);

  if (insertedFields && insertedFields.length > 0) {
    const fieldIdByKey = new Map<string, string>();
    for (const f of insertedFields) {
      fieldIdByKey.set(f.field_key as string, f.id as string);
    }

    // Create a term mapping for each header that matched a known field.
    // This maps the Excel column name → the canonical field so the
    // normalization engine can resolve raw OCR labels to the right column.
    const mappings = headers
      .filter((h) => matchHeaderToFieldKey(h.header))
      .map((h, idx) => {
        const fieldKey = matchHeaderToFieldKey(h.header)!;
        const fieldId = fieldIdByKey.get(fieldKey);
        if (!fieldId) return null;
        return {
          org_id: context.orgId,
          raw_label: h.header,
          canonical_field_id: fieldId,
          match_mode: "case_insensitive",
          priority: idx,
          is_active: true,
        };
      })
      .filter(Boolean);

    if (mappings.length > 0) {
      // Clear existing mappings and insert new ones
      await supabase
        .from("org_term_mappings")
        .delete()
        .eq("org_id", context.orgId);

      const { error: mapError } = await supabase
        .from("org_term_mappings")
        .insert(mappings);

      if (mapError) {
        console.error("[import-template] Failed to create term mappings:", mapError.message);
      }
    }
  }

  // Log activity event
  const matchedCount = headers.filter((h) => matchHeaderToFieldKey(h.header)).length;
  void appendActivityEvent({
    eventType: "system.config_updated",
    category: "system",
    severity: "info",
    notificationPolicy: "actor_only",
    payload: {
      config_area: "Excel template",
      original_filename: file.name,
      total_fields: headers.length,
      matched_fields: matchedCount,
      field_names: headers.map((h) => h.header).slice(0, 10),
    },
  }).catch(() => {});

  return NextResponse.json({
    success: true,
    fields: headers.map((h) => ({
      field_key: matchHeaderToFieldKey(h.header) ?? h.header.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
      display_name: h.header,
      value_type_code: h.detectedType,
      matched: !!matchHeaderToFieldKey(h.header),
    })),
    total: headers.length,
    matched: matchedCount,
  });
}
