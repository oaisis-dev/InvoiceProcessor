/**
 * POST /api/invoices/mark-exported
 *
 * Lightweight endpoint that sets status='exported' and exported_at=now()
 * on the given invoice ids. No XLSX generation, no GCS upload — just a
 * fast DB update so invoices appear on the Excel Files page immediately.
 */

import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { assertRole, requireAuthContext } from "@/lib/auth/authz";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(request: NextRequest) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  const roleError = assertRole(context, ["admin", "manager"]);
  if (roleError) return roleError;

  let body: { ids?: unknown } = {};
  try {
    body = (await request.json()) as { ids?: unknown };
  } catch {
    return NextResponse.json(
      { error: { message: "Invalid JSON body" } },
      { status: 400 },
    );
  }

  if (!Array.isArray(body.ids) || body.ids.length === 0) {
    return NextResponse.json(
      { error: { message: "ids must be a non-empty array" } },
      { status: 400 },
    );
  }

  const ids = body.ids.filter(
    (id): id is string => typeof id === "string" && id.trim().length > 0,
  );

  if (ids.length === 0) {
    return NextResponse.json({ updated: 0 });
  }

  // Use admin client to bypass RLS — we already verified auth + role above
  const supabase = createAdminClient();
  const now = new Date().toISOString();
  const { error } = await supabase
    .from("invoices")
    .update({ status: "exported", exported_at: now })
    .eq("org_id", context.orgId)
    .in("id", ids);

  if (error) {
    return NextResponse.json(
      { error: { message: error.message } },
      { status: 500 },
    );
  }

  revalidatePath("/invoices");
  revalidatePath("/invoices/excel-files");

  return NextResponse.json({ updated: ids.length });
}
