import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  assertLocationAccess,
  assertRole,
  requireAuthContext,
} from "@/lib/auth/authz";
import { appendActivityEvent } from "@/lib/api/activity-events";
import { computeHasMismatch, parseInvoiceCharges } from "@/lib/invoice/mismatch";
import { createAdminClient } from "@/lib/supabase/admin";
import { getInvoiceById } from "@/lib/queries/invoices";

const OCR_SERVICE_URL = process.env.OCR_SERVICE_URL;

/** Statuses that allow manual field edits. */
const EDITABLE_STATUSES = new Set(["ready_for_review", "exported"]);

/**
 * Diff and persist line items in parallel (delete + upsert concurrently).
 */
async function saveLineItems(
  supabase: SupabaseClient,
  invoiceId: string,
  incomingItems: Record<string, unknown>[],
) {
  const { data: existingItems, error: fetchItemsError } = await supabase
    .from("invoice_line_items")
    .select("id")
    .eq("invoice_id", invoiceId);

  if (fetchItemsError) {
    throw new Error(`Failed to fetch line items: ${fetchItemsError.message}`);
  }

  const existingIds = new Set((existingItems ?? []).map((r) => r.id as string));
  const toInsert: Record<string, unknown>[] = [];
  const toUpsert: Record<string, unknown>[] = [];
  const incomingIds = new Set<string>();

  for (let i = 0; i < incomingItems.length; i++) {
    const item = incomingItems[i]!;
    const itemId = item.id as string | undefined;
    const fields = {
      invoice_id: invoiceId,
      sort_order: i,
      quantity: item.quantity ?? null,
      size: item.size ?? null,
      unit: item.unit ?? null,
      description: item.description ?? null,
      item_code: item.item_code ?? null,
      unit_price: item.unit_price ?? null,
      extended_price: item.extended_price ?? null,
      tax_amount: item.tax_amount ?? null,
      category: item.category ?? null,
      account: item.account ?? null,
      sub_account: item.sub_account ?? null,
      extra: item.extra ?? {},
    };

    if (itemId && existingIds.has(itemId)) {
      incomingIds.add(itemId);
      toUpsert.push({ id: itemId, ...fields });
    } else {
      toInsert.push(fields);
    }
  }

  const toDeleteIds = [...existingIds].filter((eid) => !incomingIds.has(eid));
  const ops: Promise<void>[] = [];

  if (toDeleteIds.length > 0) {
    ops.push(
      (async () => {
        const { error } = await supabase.from("invoice_line_items").delete().in("id", toDeleteIds);
        if (error) throw new Error(`Failed to delete line items: ${error.message}`);
      })()
    );
  }

  // Batch upsert instead of one-by-one updates
  if (toUpsert.length > 0) {
    ops.push(
      (async () => {
        const { error } = await supabase.from("invoice_line_items").upsert(toUpsert);
        if (error) throw new Error(`Failed to upsert line items: ${error.message}`);
      })()
    );
  }

  if (toInsert.length > 0) {
    ops.push(
      (async () => {
        const { error } = await supabase.from("invoice_line_items").insert(toInsert);
        if (error) throw new Error(`Failed to insert line items: ${error.message}`);
      })()
    );
  }

  await Promise.all(ops);
}

/**
 * GET /api/invoices/[id] — returns the invoice with line items.
 * If `raw_extraction` is missing and OCR_SERVICE_URL is set, calls the OCR
 * service on-demand to populate it so the review form has fresh field data.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;

  const { id } = await params;
  const invoice = await getInvoiceById(id);
  if (!invoice) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  const locationError = assertLocationAccess(
    authResult.context,
    invoice.location_id ?? null
  );
  if (locationError) return locationError;

  // On-demand OCR enrichment: fire-and-forget so the form loads instantly.
  // The result is persisted to raw_extraction, so a subsequent fetch
  // (via react-query refetch) will pick up the enriched data.
  const rawExtraction = invoice.raw_extraction as Record<string, unknown> | null;
  const hasExtraction =
    rawExtraction &&
    ((rawExtraction.extraction && typeof rawExtraction.extraction === "object") ||
      (rawExtraction.header && typeof rawExtraction.header === "object"));

  if (!hasExtraction && OCR_SERVICE_URL && invoice.stored_path) {
    const storedPath = invoice.stored_path;
    // Fire and forget — do not await
    void (async () => {
      try {
        const res = await fetch(`${OCR_SERVICE_URL}/parse-and-extract`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            file_path: storedPath,
            strategy: "fast",
            max_passes: 2,
          }),
          signal: AbortSignal.timeout(90_000),
        });
        if (res.ok) {
          const ocrJson = (await res.json()) as Record<string, unknown>;
          const admin = createAdminClient();
          await admin
            .from("invoices")
            .update({ raw_extraction: ocrJson })
            .eq("id", id);
        }
      } catch (err) {
        console.warn(`[invoices/${id}] background OCR enrichment failed:`, err);
      }
    })();
  }

  return NextResponse.json(invoice);
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireAuthContext();
  if (authResult.error) {
    return authResult.error;
  }
  const { context } = authResult;

  const { id } = await params;
  const supabase = context.supabase;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { data: existing, error: fetchError } = await supabase
    .from("invoices")
    .select("id, status, location_id, vendor_name, metadata")
    .eq("id", id)
    .single();

  if (fetchError || !existing) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  const locationError = assertLocationAccess(
    context,
    (existing.location_id as string | null) ?? null
  );
  if (locationError) {
    return locationError;
  }

  const shouldCancelInvoice = body.status === "cancelled";
  if (body.status !== undefined && !shouldCancelInvoice) {
    return NextResponse.json(
      {
        error:
          'Only status transition supported by this route is "cancelled".',
      },
      { status: 400 }
    );
  }

  if (shouldCancelInvoice) {
    const roleError = assertRole(context, ["admin", "manager"]);
    if (roleError) {
      return roleError;
    }
    if (existing.status === "cancelled") {
      return NextResponse.json(
        { error: "Invoice is already cancelled" },
        { status: 400 }
      );
    }
  } else if (!EDITABLE_STATUSES.has(existing.status)) {
    return NextResponse.json(
      {
        error: `Invoice cannot be edited in status "${existing.status}". Allowed: ${[...EDITABLE_STATUSES].join(", ")}`,
      },
      { status: 400 }
    );
  }

  // -- Build invoice-level updates ------------------------------------------

  const allowedTopLevelFields = [
    "vendor_name",
    "vendor_address",
    "invoice_number",
    "invoice_date",
    "due_date",
    "payment_terms",
    "purchase_order_number",
    "total_amount",
    "subtotal",
    "tax_amount",
    "tax_rate",
    "currency",
    "customer_name",
    "customer_address",
    "vendor_phone",
    "vendor_email",
  ] as const;

  const updates: Record<string, unknown> = {};
  for (const field of allowedTopLevelFields) {
    if (field in body) {
      updates[field] = body[field];
    }
  }

  if (shouldCancelInvoice) {
    updates.status = "cancelled";
    if (typeof body.rejection_note === "string") {
      updates.rejection_note = body.rejection_note.trim();
    }
  }

  // Persist metadata (contains OCR extraction overrides, subtotals, etc.)
  const metaBody = body.metadata as Record<string, unknown> | undefined;
  if (metaBody && typeof metaBody === "object") {
    const isNonInvoiceOverride = metaBody.non_invoice_override === true;
    if (isNonInvoiceOverride) {
      updates.is_non_invoice = false;
    }
    // Merge caller-supplied metadata into what's already stored (fetched above)
    const currentMeta = (existing.metadata as Record<string, unknown>) ?? {};
    updates.metadata = { ...currentMeta, ...metaBody };
  }

  const lineItemsProvided = "line_items" in body && Array.isArray(body.line_items);
  if (Object.keys(updates).length === 0 && !lineItemsProvided) {
    return NextResponse.json(
      { error: "No valid fields to update" },
      { status: 400 }
    );
  }

  // -- Execute writes in parallel where possible ----------------------------

  const writePromises: Promise<unknown>[] = [];

  if (Object.keys(updates).length > 0) {
    writePromises.push(
      (async () => {
        const { error: updateError } = await supabase.from("invoices").update(updates).eq("id", id);
        if (updateError) throw new Error(`Failed to update invoice: ${updateError.message}`);
      })()
    );
  }

  if (lineItemsProvided) {
    writePromises.push(saveLineItems(supabase, id, body.line_items as Record<string, unknown>[]));
  }

  try {
    await Promise.all(writePromises);
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 }
    );
  }

  // -- Refetch updated invoice (required for response) ----------------------

  const { data: refetched, error: refetchError } = await supabase
    .from("invoices")
    .select("*, invoice_line_items(*)")
    .eq("id", id)
    .single();

  if (refetchError || !refetched) {
    return NextResponse.json(
      { error: "Invoice updated but failed to refetch" },
      { status: 500 }
    );
  }

  const updatedRecord = refetched as Record<string, unknown>;
  const lineItemsArr = (updatedRecord.invoice_line_items ?? []) as {
    extended_price: number | null;
    tax_amount: number | null;
  }[];
  const charges = parseInvoiceCharges(
    updatedRecord.normalized_document as Record<string, unknown>
  );
  const hasMismatch = computeHasMismatch(
    updatedRecord.total_amount as number | null,
    lineItemsArr,
    charges
  );

  // -- Fire-and-forget: activity log, mismatch update, revalidation ---------
  void appendActivityEvent({
    eventType: "invoice.corrected",
    category: "invoice",
    severity: "info",
    resourceType: "invoice",
    resourceId: id,
    notificationPolicy: "actor_only",
    payload: {
      updated_fields: Object.keys(updates),
      vendor_name: (updates.vendor_name as string) || (existing.vendor_name as string) || "Unknown vendor",
    },
  });

  if ((updatedRecord.has_total_mismatch as boolean) !== hasMismatch) {
    void supabase
      .from("invoices")
      .update({ has_total_mismatch: hasMismatch })
      .eq("id", id);
  }

  revalidatePath("/invoices");
  revalidatePath("/");

  // Reshape joined line items to match the expected `line_items` key
  const { invoice_line_items, ...invoice } = updatedRecord;
  return NextResponse.json({
    ...invoice,
    has_total_mismatch: hasMismatch,
    line_items: invoice_line_items ?? [],
  });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireAuthContext();
  if (authResult.error) {
    return authResult.error;
  }
  const { context } = authResult;

  const roleError = assertRole(context, ["admin", "manager"]);
  if (roleError) {
    return roleError;
  }

  const { id } = await params;

  // Fetch invoice (uses RLS-scoped client for SELECT)
  const { data: existing, error: fetchError } = await context.supabase
    .from("invoices")
    .select("id, status, location_id, vendor_name, invoice_number, original_filename, stored_path")
    .eq("id", id)
    .single();

  if (fetchError || !existing) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  const locationError = assertLocationAccess(
    context,
    (existing.location_id as string | null) ?? null
  );
  if (locationError) {
    return locationError;
  }

  await appendActivityEvent({
    eventType: "invoice.deleted",
    category: "invoice",
    severity: "info",
    resourceType: "invoice",
    resourceId: id,
    notificationPolicy: "actor_only",
    payload: {
      vendor_name: existing.vendor_name ?? "",
    },
  });

  // Delete PDF from Supabase storage. Files live in the vault bucket for
  // newer org-scoped paths, or in the invoices bucket for legacy web-upload
  // paths like "invoices/<id>/file.pdf". Failures are non-fatal — we still
  // want to delete the DB row even if the file is already missing.
  const adminSupabase = createAdminClient();
  if (existing.stored_path) {
    const storedPath = existing.stored_path as string;
    try {
      if (storedPath.startsWith("invoices/")) {
        await adminSupabase.storage
          .from("invoices")
          .remove([storedPath.replace(/^invoices\//, "")]);
      } else {
        await adminSupabase.storage.from("vault").remove([storedPath]);
      }
    } catch (storageErr) {
      console.warn(
        `[invoices/${id}] storage file delete failed (continuing):`,
        storageErr instanceof Error ? storageErr.message : storageErr,
      );
    }
  }

  // Delete invoice record (admin client bypasses RLS; CASCADE handles children)
  const { error: deleteError } = await adminSupabase
    .from("invoices")
    .delete()
    .eq("id", id);

  if (deleteError) {
    return NextResponse.json(
      { error: `Failed to delete invoice: ${deleteError.message}` },
      { status: 500 }
    );
  }

  revalidatePath("/invoices");
  revalidatePath("/");

  return NextResponse.json({ success: true });
}
