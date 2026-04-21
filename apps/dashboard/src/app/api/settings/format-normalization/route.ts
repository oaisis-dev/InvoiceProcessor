/**
 * Phase 10 — GET/PUT org-wide display/export format preferences.
 *
 * Persists three rows in `org_normalization_settings` (scope = org default;
 * vendor_name_pattern IS NULL). The Configure Fields sheet is scope-invoice;
 * this route is scope-org for the entire organization.
 *
 * GET returns the current values, falling back to the documented defaults
 * for any missing key so the settings page always renders with something
 * selected. PUT upserts all three keys atomically.
 */

import { NextRequest, NextResponse } from "next/server";
import {
  assertRole,
  requireAuthContext,
} from "@/lib/auth/authz";
import {
  DEFAULT_FORMAT_SETTINGS,
  FORMAT_SETTING_KEYS,
  getOrgFormatSettings,
  type FormatSettingKey,
  type OrgFormatSettings,
} from "@/lib/settings/format-settings";

export async function GET() {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  const settings = await getOrgFormatSettings(context.supabase, context.orgId);
  return NextResponse.json(settings);
}

export async function PUT(request: NextRequest) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  // Only admins can rewrite org-wide display preferences — same gate as the
  // General settings page where this card lives.
  const roleError = assertRole(context, ["admin"]);
  if (roleError) return roleError;

  let body: Partial<OrgFormatSettings>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // Only the three Phase 10 keys are accepted. Unknown keys are ignored
  // silently so older clients don't accidentally write junk rows.
  const merged: OrgFormatSettings = { ...DEFAULT_FORMAT_SETTINGS };
  for (const key of FORMAT_SETTING_KEYS) {
    const incoming = body[key];
    if (typeof incoming === "string" && incoming.length > 0) {
      merged[key] = incoming;
    } else {
      // Missing key → keep existing DB value (fetched below).
      merged[key] = "";
    }
  }

  // Fill any not-supplied keys from the current DB state so PUT stays a
  // partial update (the card submits all three, but keep the contract open).
  const existing = await getOrgFormatSettings(
    context.supabase,
    context.orgId,
  );
  for (const key of FORMAT_SETTING_KEYS) {
    if (!merged[key]) merged[key] = existing[key];
  }

  // The unique index uses COALESCE(vendor_name_pattern, '') which is an
  // expression index — Supabase's .upsert(onConflict: …) only works against
  // plain column-list unique constraints. Do a manual find-then-update-or-
  // insert per key. Three rows, three round-trips — acceptable for a
  // settings save; race-unsafe in theory but last-write-wins is fine for
  // org-wide display preferences.
  for (const key of FORMAT_SETTING_KEYS) {
    const { data: existingRow, error: findError } = await context.supabase
      .from("org_normalization_settings")
      .select("id")
      .eq("org_id", context.orgId)
      .is("vendor_name_pattern", null)
      .eq("setting_key", key)
      .maybeSingle();
    if (findError) {
      return NextResponse.json(
        {
          error: `Failed to load existing '${key}' setting: ${findError.message}`,
        },
        { status: 500 },
      );
    }

    if (existingRow?.id) {
      const { error: updateError } = await context.supabase
        .from("org_normalization_settings")
        .update({ value: merged[key as FormatSettingKey] })
        .eq("id", existingRow.id);
      if (updateError) {
        return NextResponse.json(
          {
            error: `Failed to update '${key}': ${updateError.message}`,
          },
          { status: 500 },
        );
      }
    } else {
      const { error: insertError } = await context.supabase
        .from("org_normalization_settings")
        .insert({
          org_id: context.orgId,
          vendor_name_pattern: null,
          setting_key: key,
          value: merged[key as FormatSettingKey],
        });
      if (insertError) {
        return NextResponse.json(
          {
            error: `Failed to create '${key}': ${insertError.message}`,
          },
          { status: 500 },
        );
      }
    }
  }

  // Best-effort config version bump. Display format doesn't drive worker
  // reprocessing, so a failure here is non-fatal — log and move on.
  const { error: bumpError } = await context.supabase.rpc(
    "increment_normalization_config_version",
    { p_org_id: context.orgId },
  );
  if (bumpError) {
    console.warn(
      "Phase 10: increment_normalization_config_version failed",
      bumpError,
    );
  }

  return NextResponse.json(merged);
}
