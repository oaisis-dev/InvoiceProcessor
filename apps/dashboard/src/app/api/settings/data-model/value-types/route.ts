/**
 * Phase 9 — read-only lookup of canonical_value_types.
 *
 * Needed by persistAll() to resolve a pending field's `data_type` (the UI's
 * string code, e.g. "currency_amount") to the `value_type_id` UUID the
 * `org_canonical_fields` DB row requires. Kept in the dashboard rather than
 * proxied to backend-api because the table is seeded reference data with no
 * org scoping or mutation paths — a direct Supabase read is simpler and
 * avoids an extra round-trip.
 *
 * Response: `[{ id, code }, ...]` — just the two columns persistAll needs.
 */

import { NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/auth/authz";

export async function GET() {
  const authResult = await requireAuthContext();
  if (authResult.error) {
    return authResult.error;
  }
  const { context } = authResult;

  const { data, error } = await context.supabase
    .from("canonical_value_types")
    .select("id, code")
    .eq("is_active", true);

  if (error) {
    return NextResponse.json(
      { error: "Failed to load value types", detail: error.message },
      { status: 500 },
    );
  }
  return NextResponse.json(data ?? []);
}
