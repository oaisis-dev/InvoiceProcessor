import { NextRequest, NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/auth/authz";
import { publishInvoiceProcessing } from "@/lib/gcp/pubsub";
import { createAdminClient } from "@/lib/supabase/admin";
import { getDocumentContentType } from "@/lib/invoice/document-kind";

/**
 * POST /api/inbox/process
 *
 * Creates invoice records from email attachments that don't have one yet,
 * copies each attachment from the vault bucket into the invoices bucket
 * (so the OCR pipeline can access it), then queues the full processing pipeline.
 *
 * Body: { attachmentIds?: string[] }
 * If omitted, processes ALL unlinked attachments.
 */
export async function POST(request: NextRequest) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  let attachmentIds: string[] | undefined;
  try {
    const body = await request.json();
    attachmentIds = body.attachmentIds;
  } catch {
    // No body — process all unlinked
  }

  // ── Step 0: Deduplicate existing email invoices by stored_path ──
  {
    const { data: emailInvoices } = await context.supabase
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
        await context.supabase.from("invoices").delete().in("id", dupeIds);
      }
    }
  }

  // ── Step 1: Find email attachments without a linked invoice ──
  let query = context.supabase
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
    const extended = await context.supabase
      .from("email_attachments")
      .select("id, vendor_name, amount, currency, invoice_date, invoice_number")
      .in("id", ids);
    if (!extended.error && extended.data) {
      for (const row of extended.data) {
        extendedData.set(row.id as string, row as Record<string, unknown>);
      }
    }
  }

  // Get default location
  const { data: locations } = await context.supabase
    .from("locations")
    .select("id")
    .eq("is_default", true)
    .limit(1);
  const locationId = locations?.[0]?.id ?? null;

  const createdIds: string[] = [];

  // Collect stored_paths that already have invoices to avoid re-creating
  const allPaths = attachments.map((a) => a.stored_path as string);
  const { data: existingInvoices } = await context.supabase
    .from("invoices")
    .select("id, stored_path")
    .in("stored_path", allPaths);
  const existingPathMap = new Map<string, string>();
  for (const inv of existingInvoices ?? []) {
    existingPathMap.set(inv.stored_path as string, inv.id as string);
  }

  for (const att of attachments) {
    const originalPath = att.stored_path as string;
    const filename = (att.filename as string) ?? "unknown.pdf";

    // Skip if an invoice already exists for this stored_path
    const existingId = existingPathMap.get(originalPath);
    if (existingId) {
      await context.supabase
        .from("email_attachments")
        .update({ invoice_id: existingId })
        .eq("id", att.id);
      continue;
    }

    const invoiceId = crypto.randomUUID();

    // Copy the file from vault → invoices bucket so the OCR pipeline can reach it.
    // Email worker stores to vault at org-scoped paths; OCR service reads invoices bucket.
    const safeFilename = filename.replace(/[^a-zA-Z0-9._-]/g, "_");
    const invoicePath = `invoices/${invoiceId}/${safeFilename}`;
    const contentType = getDocumentContentType({ storedPath: originalPath, originalFilename: filename });

    let copied = false;
    try {
      const fileBytes = await downloadFromAnyBucket(originalPath);
      if (fileBytes) {
        const admin = createAdminClient();
        const { error: uploadErr } = await admin.storage
          .from("invoices")
          .upload(invoicePath, fileBytes, { contentType, upsert: true });
        if (!uploadErr) {
          copied = true;
        } else {
          console.warn(`[inbox/process] copy to invoices failed for ${att.id}:`, uploadErr.message);
        }
      }
    } catch (copyErr) {
      console.warn(`[inbox/process] download failed for ${att.id}:`, copyErr);
    }

    // Use the copied invoices-bucket path so the OCR pipeline can access it.
    // Fall back to original path if copy failed (pipeline may still fail, but
    // at least the invoice record is created so the user can retry manually).
    const storedPath = copied ? invoicePath : originalPath;

    const ext = extendedData.get(att.id as string) ?? {};
    const vendorName = (ext.vendor_name as string | null) ?? null;
    const totalAmount = (ext.amount as number | null) ?? null;

    const { error: insertError } = await context.supabase
      .from("invoices")
      .insert({
        id: invoiceId,
        org_id: context.orgId,
        location_id: locationId,
        status: "queued",
        source: "email",
        original_filename: filename,
        stored_path: storedPath,
        vendor_name: vendorName,
        invoice_number: (ext.invoice_number as string | null) ?? null,
        invoice_date: (ext.invoice_date as string | null) ?? null,
        total_amount: totalAmount,
        metadata: {},
        progress: 0,
      });

    if (insertError) {
      console.error("[inbox/process] insert failed:", att.id, insertError.message, insertError);
      continue;
    }

    // Link attachment to the new invoice
    await context.supabase
      .from("email_attachments")
      .update({ invoice_id: invoiceId })
      .eq("id", att.id);

    // Create a processing job record
    await context.supabase.from("processing_jobs").insert({
      invoice_id: invoiceId,
      attempt: 1,
      status: "pending",
      metadata: {},
    });

    // Publish to Pub/Sub to trigger the full invoice pipeline
    try {
      await publishInvoiceProcessing({
        invoice_id: invoiceId,
        org_id: context.orgId,
        attempt: 1,
        source: "email",
      });
      console.log("[inbox/process] queued invoice", invoiceId, "from attachment", att.id, filename);
    } catch (pubErr) {
      await context.supabase
        .from("invoices")
        .update({ status: "uploaded", error_message: `Failed to queue: ${pubErr instanceof Error ? pubErr.message : String(pubErr)}` })
        .eq("id", invoiceId);
      console.error("[inbox/process] Pub/Sub publish failed for", invoiceId, pubErr);
      continue;
    }

    createdIds.push(invoiceId);
  }

  return NextResponse.json({
    created: createdIds.length,
    invoiceIds: createdIds,
  });
}

/**
 * Download a file from vault or invoices bucket (vault-first for email attachment paths).
 */
async function downloadFromAnyBucket(storedPath: string): Promise<Buffer | null> {
  const admin = createAdminClient();
  const buckets = storedPath.startsWith("invoices/")
    ? ["invoices"]
    : ["vault", "invoices"];

  for (const bucket of buckets) {
    const { data } = await admin.storage.from(bucket).download(storedPath);
    if (data) return Buffer.from(await data.arrayBuffer());
  }
  return null;
}
