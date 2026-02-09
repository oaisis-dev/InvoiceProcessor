import { auth } from "@clerk/nextjs/server";
import { createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { NextRequest, NextResponse } from "next/server";

/** Statuses that allow manual edits. */
const EDITABLE_STATUSES = new Set(["ready_for_review", "needs_manual_review"]);

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const supabase = await createServerClient();

  // ---------- Parse body -----------
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // ---------- Fetch current invoice (RLS scoped) -----------
  const { data: existing, error: fetchError } = await supabase
    .from("invoices")
    .select("id, status, org_id")
    .eq("id", id)
    .single();

  if (fetchError || !existing) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  if (!EDITABLE_STATUSES.has(existing.status)) {
    return NextResponse.json(
      {
        error: `Invoice cannot be edited in status "${existing.status}". Allowed: ${[...EDITABLE_STATUSES].join(", ")}`,
      },
      { status: 400 }
    );
  }

  // ---------- Build update payload (whitelist allowed fields) -----------
  const allowedFields = [
    "vendor_name",
    "invoice_number",
    "invoice_date",
    "total_amount",
  ] as const;

  const updates: Record<string, unknown> = {};
  for (const field of allowedFields) {
    if (field in body) {
      updates[field] = body[field];
    }
  }

  if (Object.keys(updates).length === 0 && !("line_items" in body)) {
    return NextResponse.json(
      { error: "No valid fields to update" },
      { status: 400 }
    );
  }

  // ---------- Update invoice -----------
  if (Object.keys(updates).length > 0) {
    const { error: updateError } = await supabase
      .from("invoices")
      .update(updates)
      .eq("id", id);

    if (updateError) {
      return NextResponse.json(
        { error: `Failed to update invoice: ${updateError.message}` },
        { status: 500 }
      );
    }
  }

  // ---------- Handle line items -----------
  if ("line_items" in body && Array.isArray(body.line_items)) {
    // Replace all line items for this invoice
    // Delete existing then insert new ones
    const { error: deleteError } = await supabase
      .from("invoice_line_items")
      .delete()
      .eq("invoice_id", id);

    if (deleteError) {
      return NextResponse.json(
        { error: `Failed to update line items: ${deleteError.message}` },
        { status: 500 }
      );
    }

    const lineItems = (body.line_items as Record<string, unknown>[]).map(
      (item, index) => ({
        invoice_id: id,
        sort_order: index,
        quantity: item.quantity ?? null,
        size: item.size ?? null,
        unit: item.unit ?? null,
        description: item.description ?? null,
        item_code: item.item_code ?? null,
        unit_price: item.unit_price ?? null,
        extended_price: item.extended_price ?? null,
        category: item.category ?? null,
        account: item.account ?? null,
        sub_account: item.sub_account ?? null,
        extra: item.extra ?? {},
      })
    );

    if (lineItems.length > 0) {
      const { error: insertError } = await supabase
        .from("invoice_line_items")
        .insert(lineItems);

      if (insertError) {
        return NextResponse.json(
          { error: `Failed to insert line items: ${insertError.message}` },
          { status: 500 }
        );
      }
    }
  }

  // ---------- Audit log (admin client to bypass RLS) -----------
  const adminSupabase = createAdminClient();

  const { data: user } = await supabase
    .from("users")
    .select("id, org_id")
    .eq("external_id", userId)
    .single();

  if (user) {
    await adminSupabase.from("audit_logs").insert({
      org_id: user.org_id,
      user_id: user.id,
      action: "invoice_updated",
      resource_type: "invoice",
      resource_id: id,
      changes: {
        updated_fields: Object.keys(updates),
        line_items_replaced: "line_items" in body,
      },
    });
  }

  // ---------- Return updated invoice -----------
  const { data: updated, error: refetchError } = await supabase
    .from("invoices")
    .select("*")
    .eq("id", id)
    .single();

  if (refetchError || !updated) {
    return NextResponse.json(
      { error: "Invoice updated but failed to refetch" },
      { status: 500 }
    );
  }

  return NextResponse.json(updated);
}
