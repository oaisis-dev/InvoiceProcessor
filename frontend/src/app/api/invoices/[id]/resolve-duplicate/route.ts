import { auth } from "@clerk/nextjs/server";
import { createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { NextRequest, NextResponse } from "next/server";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const { action } = (await request.json()) as {
    action: "dismiss" | "confirm_duplicate";
  };

  if (action !== "dismiss" && action !== "confirm_duplicate") {
    return NextResponse.json(
      { error: "Invalid action. Must be 'dismiss' or 'confirm_duplicate'." },
      { status: 400 }
    );
  }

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
    .select("id, status, duplicate_status")
    .eq("id", id)
    .single();

  if (fetchError || !invoice) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  // ---------- Apply action -----------
  if (action === "dismiss") {
    const { error: updateError } = await supabase
      .from("invoices")
      .update({ duplicate_status: "dismissed" })
      .eq("id", id);

    if (updateError) {
      return NextResponse.json(
        { error: `Failed to dismiss: ${updateError.message}` },
        { status: 500 }
      );
    }
  } else {
    // confirm_duplicate — cancel the invoice
    const { error: updateError } = await supabase
      .from("invoices")
      .update({
        duplicate_status: "confirmed_duplicate",
        status: "cancelled",
      })
      .eq("id", id);

    if (updateError) {
      return NextResponse.json(
        { error: `Failed to confirm duplicate: ${updateError.message}` },
        { status: 500 }
      );
    }
  }

  // ---------- Audit log -----------
  const adminSupabase = createAdminClient();
  await adminSupabase.from("audit_logs").insert({
    org_id: user.org_id,
    user_id: user.id,
    action: action === "dismiss" ? "duplicate_dismissed" : "duplicate_confirmed",
    resource_type: "invoice",
    resource_id: id,
    changes: { previous_duplicate_status: invoice.duplicate_status },
  });

  return NextResponse.json({ success: true });
}
