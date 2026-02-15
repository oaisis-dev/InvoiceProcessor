import { auth } from "@clerk/nextjs/server";
import { createServerClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";
import { publishInvoiceProcessing } from "@/lib/gcp/pubsub";

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const supabase = await createServerClient();

  // Look up user for org_id
  const { data: user, error: userError } = await supabase
    .from("users")
    .select("id, org_id")
    .eq("external_id", userId)
    .single();

  if (userError || !user) {
    return NextResponse.json({ error: "User not found" }, { status: 403 });
  }

  // Fetch invoice (RLS-scoped)
  const { data: invoice, error: fetchError } = await supabase
    .from("invoices")
    .select("id, status, org_id")
    .eq("id", id)
    .single();

  if (fetchError || !invoice) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  // Get latest attempt number
  const { data: lastJob } = await supabase
    .from("processing_jobs")
    .select("attempt")
    .eq("invoice_id", id)
    .order("attempt", { ascending: false })
    .limit(1)
    .single();

  const nextAttempt = (lastJob?.attempt ?? 0) + 1;

  // Full reprocess: reset status, clear all pipeline metadata/columns so
  // every step's should_run returns true, and delete existing line items.
  const { error: updateError } = await supabase
    .from("invoices")
    .update({
      status: "queued",
      error_message: null,
      progress: 0,
      processing_stage: null,
      metadata: {},
      raw_text: null,
      vendor_name: null,
      invoice_number: null,
      invoice_date: null,
      total_amount: null,
      confidence_scores: null,
      duplicate_status: "unchecked",
      duplicate_of: null,
      duplicate_group_id: null,
    })
    .eq("id", id);

  if (!updateError) {
    // Delete existing line items so classify's should_run returns true
    await supabase.from("invoice_line_items").delete().eq("invoice_id", id);
  }

  if (updateError) {
    return NextResponse.json(
      { error: `Failed to reset invoice: ${updateError.message}` },
      { status: 500 }
    );
  }

  // Create new processing job
  await supabase.from("processing_jobs").insert({
    invoice_id: id,
    attempt: nextAttempt,
    status: "pending",
    metadata: {},
  });

  // Publish to Pub/Sub
  try {
    await publishInvoiceProcessing({
      invoice_id: id,
      org_id: invoice.org_id,
      attempt: nextAttempt,
      source: "retry",
    });
  } catch (err) {
    // Revert if publish fails
    await supabase
      .from("invoices")
      .update({ status: "failed" })
      .eq("id", id);
    return NextResponse.json(
      { error: `Failed to queue retry: ${err instanceof Error ? err.message : String(err)}` },
      { status: 500 }
    );
  }

  return NextResponse.json({ status: "queued", attempt: nextAttempt });
}
