/**
 * POST /api/invoices/mark-exported
 *
 * Records an export batch so it appears on the Excel Files page.
 * Sets exported_at on invoices that don't have it yet (non-destructive).
 * Also tries to insert into excel_exports table if it exists.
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

  const supabase = createAdminClient();
  const now = new Date().toISOString();
  const date = now.slice(0, 10);

  // Set exported_at only on invoices that don't have it yet —
  // never overwrite, so existing file groupings stay intact.
  await supabase
    .from("invoices")
    .update({ exported_at: now })
    .eq("org_id", context.orgId)
    .is("exported_at", null)
    .in("id", ids);

  // Try to insert into excel_exports table (may not exist yet).
  // Get total amount for the batch.
  const { data: invData } = await supabase
    .from("invoices")
    .select("total_amount")
    .in("id", ids);

  const totalAmount = (invData ?? []).reduce(
    (sum, inv) => sum + ((inv as { total_amount: number | null }).total_amount ?? 0),
    0,
  );

  const { error: insertError } = await supabase.from("excel_exports").insert({
    org_id: context.orgId,
    filename: `invoices-${date}.xlsx`,
    stored_path: "",
    invoice_ids: ids,
    invoice_count: ids.length,
    total_amount: totalAmount,
    file_size: null,
    created_by: context.appUserId,
  });

  if (insertError) {
    console.error(`[mark-exported] excel_exports insert failed: ${insertError.message}`);
  }

  revalidatePath("/invoices");
  revalidatePath("/invoices/excel-files");

  return NextResponse.json({ updated: ids.length });
}
