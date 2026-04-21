import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * POST /api/inbox/process
 *
 * Creates invoice records from email attachments that don't have one yet.
 * Sets status to "ready_for_review" so they appear in the Invoices tab
 * immediately (OCR enrichment already ran or will run on the invoice side).
 *
 * Uses lightweight auth to avoid the slow requireAuthContext() round-trip.
 *
 * Body: { attachmentIds?: string[] }
 * If omitted, processes ALL unlinked attachments.
 */
export async function POST(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createAdminClient();
  const { data: user } = await supabase
    .from("users")
    .select("org_id")
    .or(`external_id.eq.${userId},clerk_dev_id.eq.${userId},clerk_prod_id.eq.${userId}`)
    .maybeSingle();

  if (!user?.org_id) {
    return NextResponse.json({ error: "User not found" }, { status: 403 });
  }

  const orgId = user.org_id as string;

  let attachmentIds: string[] | undefined;
  try {
    const body = await request.json();
    attachmentIds = body.attachmentIds;
  } catch {
    // No body — process all unlinked
  }

  // ── Step 0: Deduplicate existing email invoices by stored_path ──
  // Delete duplicates keeping only the oldest per stored_path
  {
    const { data: emailInvoices } = await supabase
      .from("invoices")
      .select("id, stored_path, created_at")
      .eq("source", "email")
      .order("created_at", { ascending: true });

    if (emailInvoices && emailInvoices.length > 0) {
      const seen = new Set<string>();
      const dupeIds: string[] = [];
      for (const inv of emailInvoices) {
        const path = inv.stored_path as string;
        if (seen.has(path)) {
          dupeIds.push(inv.id as string);
        } else {
          seen.add(path);
        }
      }
      if (dupeIds.length > 0) {
        console.log(`[inbox/process] cleaning up ${dupeIds.length} duplicate email invoices`);
        await supabase.from("invoices").delete().in("id", dupeIds);
      }
    }
  }

  // ── Step 1: Find email attachments without a linked invoice ──
  let query = supabase
    .from("email_attachments")
    .select("id, filename, stored_path, email_ingestion_id")
    .is("invoice_id", null)
    .not("stored_path", "is", null);

  if (attachmentIds && attachmentIds.length > 0) {
    query = query.in("id", attachmentIds);
  }

  const { data: attachments, error: fetchError } = await query;

  if (fetchError) {
    console.error("[inbox/process] fetch error:", fetchError.message);
    return NextResponse.json(
      { error: { message: fetchError.message } },
      { status: 500 },
    );
  }

  console.log("[inbox/process] found", attachments?.length ?? 0, "unlinked attachments");

  if (!attachments || attachments.length === 0) {
    return NextResponse.json({ created: 0, invoiceIds: [] });
  }

  // Try to read extended fields (vendor_name, amount, etc.) — may not exist
  const extendedData = new Map<string, Record<string, unknown>>();
  {
    const ids = attachments.map((a) => a.id);
    const extended = await supabase
      .from("email_attachments")
      .select("id, vendor_name, amount, currency, invoice_date, invoice_number")
      .in("id", ids);
    if (!extended.error && extended.data) {
      for (const row of extended.data) {
        extendedData.set(row.id as string, row as Record<string, unknown>);
      }
    }
  }

  // Get ingestion metadata for display_name fallback
  const ingestionIds = [...new Set(attachments.map((a) => a.email_ingestion_id).filter(Boolean))];
  const ingestionMap = new Map<string, Record<string, unknown>>();
  if (ingestionIds.length > 0) {
    const { data: ingestions } = await supabase
      .from("email_ingestions")
      .select("id, from_email, subject")
      .in("id", ingestionIds);
    for (const ing of ingestions ?? []) {
      ingestionMap.set(ing.id as string, ing as Record<string, unknown>);
    }
  }

  // Get default location
  const { data: locations } = await supabase
    .from("locations")
    .select("id")
    .eq("is_default", true)
    .limit(1);
  const locationId = locations?.[0]?.id ?? null;

  const createdIds: string[] = [];

  // Collect stored_paths that already have invoices to avoid re-creating
  const allPaths = attachments.map((a) => a.stored_path as string);
  const { data: existingInvoices } = await supabase
    .from("invoices")
    .select("id, stored_path")
    .in("stored_path", allPaths);
  const existingPathMap = new Map<string, string>();
  for (const inv of existingInvoices ?? []) {
    existingPathMap.set(inv.stored_path as string, inv.id as string);
  }

  for (const att of attachments) {
    const storedPath = att.stored_path as string;
    const filename = (att.filename as string) ?? "unknown.pdf";

    // Skip if an invoice already exists for this stored_path
    const existingId = existingPathMap.get(storedPath);
    if (existingId) {
      // Just link the attachment to the existing invoice
      await supabase
        .from("email_attachments")
        .update({ invoice_id: existingId })
        .eq("id", att.id);
      continue;
    }

    const invoiceId = crypto.randomUUID();
    const ext = extendedData.get(att.id as string) ?? {};
    const ingestion = ingestionMap.get(att.email_ingestion_id as string);

    // Resolve vendor name from extended data or ingestion
    const vendorName =
      (ext.vendor_name as string | null) ??
      (ingestion?.from_email as string | null) ??
      null;

    // Create invoice record — ready_for_review so it shows immediately
    const { error: insertError } = await supabase
      .from("invoices")
      .insert({
        id: invoiceId,
        org_id: orgId,
        location_id: locationId,
        status: "ready_for_review",
        source: "email",
        original_filename: filename,
        stored_path: storedPath,
        vendor_name: vendorName,
        invoice_number: (ext.invoice_number as string | null) ?? null,
        invoice_date: (ext.invoice_date as string | null) ?? null,
        total_amount: (ext.amount as number | null) ?? null,
        metadata: {},
        progress: 100,
      });

    if (insertError) {
      console.error("[inbox/process] insert failed:", att.id, insertError.message, insertError);
      continue;
    }
    console.log("[inbox/process] created invoice", invoiceId, "from attachment", att.id, filename);

    // Link attachment to the new invoice
    await supabase
      .from("email_attachments")
      .update({ invoice_id: invoiceId })
      .eq("id", att.id);

    createdIds.push(invoiceId);
  }

  return NextResponse.json({
    created: createdIds.length,
    invoiceIds: createdIds,
  });
}
