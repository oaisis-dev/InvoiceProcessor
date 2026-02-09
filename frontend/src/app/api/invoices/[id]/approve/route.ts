import { auth } from "@clerk/nextjs/server";
import { createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { NextRequest, NextResponse } from "next/server";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const supabase = await createServerClient();

  // ---------- Look up internal user -----------
  const { data: user, error: userError } = await supabase
    .from("users")
    .select("id, org_id")
    .eq("external_id", userId)
    .single();

  if (userError || !user) {
    return NextResponse.json(
      { error: "User not found in database" },
      { status: 403 }
    );
  }

  // ---------- Fetch invoice (RLS scoped) -----------
  const { data: invoice, error: fetchError } = await supabase
    .from("invoices")
    .select("id, status")
    .eq("id", id)
    .single();

  if (fetchError || !invoice) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  if (invoice.status === "approved") {
    return NextResponse.json(
      { error: "Invoice is already approved" },
      { status: 400 }
    );
  }

  if (invoice.status !== "ready_for_review" && invoice.status !== "needs_manual_review") {
    return NextResponse.json(
      {
        error: `Invoice cannot be approved in status "${invoice.status}". Must be "ready_for_review" or "needs_manual_review".`,
      },
      { status: 400 }
    );
  }

  // ---------- Approve -----------
  const now = new Date().toISOString();
  const { data: updated, error: updateError } = await supabase
    .from("invoices")
    .update({
      status: "approved",
      approved_by: user.id,
      approved_at: now,
    })
    .eq("id", id)
    .select("*")
    .single();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: `Failed to approve invoice: ${updateError?.message}` },
      { status: 500 }
    );
  }

  // ---------- Audit log -----------
  const adminSupabase = createAdminClient();
  await adminSupabase.from("audit_logs").insert({
    org_id: user.org_id,
    user_id: user.id,
    action: "approved",
    resource_type: "invoice",
    resource_id: id,
    changes: { previous_status: invoice.status },
  });

  return NextResponse.json(updated);
}
