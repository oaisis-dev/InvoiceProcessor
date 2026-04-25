import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import {
  assertLocationAccess,
  forbiddenResponse,
  requireAuthContext,
} from "@/lib/auth/authz";
import { appendActivityEvent } from "@/lib/api/activity-events";
import {
  getSubscriptionUsage,
  canUploadInvoices,
} from "@/lib/billing/enforcement";
import { uploadFile } from "@/lib/storage/supabase-storage";
import { publishInvoiceProcessing } from "@/lib/gcp/pubsub";

const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/**
 * POST a .docx to the OCR service's conversion endpoint, return the
 * converted PDF bytes. Inlined rather than pulled from @invoiceprocessor/
 * shared to avoid adding a workspace dep to the dashboard just for this.
 * Mirrors packages/shared/src/utils/docx-conversion-client.ts.
 */
async function convertDocxToPdf(
  docxBytes: Buffer,
  filename: string,
  ocrServiceUrl: string,
): Promise<Buffer> {
  const baseUrl = ocrServiceUrl.replace(/\/$/, "");
  const blob = new Blob([new Uint8Array(docxBytes).slice().buffer], {
    type: DOCX_MIME_TYPE,
  });
  const form = new FormData();
  form.append("file", blob, filename);
  const res = await fetch(`${baseUrl}/convert/docx-to-pdf`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    let detail = `status ${res.status}`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body.detail) detail = body.detail;
    } catch {
      // body wasn't JSON
    }
    throw new Error(`OCR /convert/docx-to-pdf failed: ${detail}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

const MAX_FILES = 20;
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const DEDUPE_WINDOW_HOURS = 72;
const ACCEPTED_MIME_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/png",
  "image/jpeg",
  "image/tiff",
]);

type UploadResultItem = {
  fileName: string;
  fileId?: string;
  invoiceId?: string;
  status: "queued" | "failed" | "skipped_duplicate";
  duplicateOf?: string;
  duplicateUploadedAt?: string;
  error?: string;
};

export async function POST(request: NextRequest) {
  const authResult = await requireAuthContext();
  if (authResult.error) {
    return authResult.error;
  }
  const { context } = authResult;

  // ---------- Subscription enforcement -----------
  const usage = await getSubscriptionUsage(
    context.supabase,
    context.orgId
  );
  const uploadCheck = canUploadInvoices(usage);
  if (!uploadCheck.allowed) {
    return forbiddenResponse(
      "SUBSCRIPTION_LIMIT_REACHED",
      uploadCheck.reason ?? "Upload limit reached"
    );
  }

  // ---------- Parse multipart form data -----------
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Invalid multipart/form-data request" },
      { status: 400 }
    );
  }

  const files = formData.getAll("files");
  if (files.length === 0) {
    return NextResponse.json(
      { error: "No files provided" },
      { status: 400 }
    );
  }

  if (files.length > MAX_FILES) {
    return NextResponse.json(
      { error: `Too many files. Maximum is ${MAX_FILES}.` },
      { status: 400 }
    );
  }

  // ---------- Validate all files upfront -----------
  const validFiles: File[] = [];
  for (const entry of files) {
    if (!(entry instanceof File)) {
      return NextResponse.json(
        { error: "Each entry in 'files' must be a file" },
        { status: 400 }
      );
    }

    if (!ACCEPTED_MIME_TYPES.has(entry.type)) {
      return NextResponse.json(
        { error: `File "${entry.name}" is not an accepted type. Accepted: PDF, PNG, JPG, TIFF` },
        { status: 400 }
      );
    }

    if (entry.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: `File "${entry.name}" exceeds the 10 MB size limit` },
        { status: 400 }
      );
    }

    validFiles.push(entry);
  }

  const requestLocationId = formData.get("location_id");
  const targetLocationId =
    typeof requestLocationId === "string" && requestLocationId.trim()
      ? requestLocationId.trim()
      : context.locationId;

  if (!targetLocationId) {
    return forbiddenResponse(
      "LOCATION_SCOPE_REQUIRED",
      "A location_id is required for invoice uploads."
    );
  }

  const locationError = assertLocationAccess(context, targetLocationId);
  if (locationError) {
    return locationError;
  }

  const fileIds = formData
    .getAll("file_ids")
    .filter((entry): entry is string => typeof entry === "string");
  const dedupeCutoff = new Date(
    Date.now() - DEDUPE_WINDOW_HOURS * 60 * 60 * 1000
  ).toISOString();

  // ---------- Process each file -----------
  const createdIds: string[] = [];
  const results: UploadResultItem[] = [];

  for (const [index, file] of validFiles.entries()) {
    const clientFileId = fileIds[index];

    let fileBuffer = Buffer.from(await file.arrayBuffer());
    let uploadFilename = file.name;
    let uploadMime = file.type || "application/octet-stream";

    // If the user uploaded a .docx, convert to PDF via OCR service before
    // hashing/storing. Keeping the stored object as PDF means the PDF
    // viewer (and everything downstream) sees a single canonical format.
    if (uploadMime === DOCX_MIME_TYPE || file.name.toLowerCase().endsWith(".docx")) {
      try {
        const ocrUrl = process.env.OCR_SERVICE_URL || "http://localhost:8081";
        const converted = await convertDocxToPdf(fileBuffer, file.name, ocrUrl);
        // Re-allocate into a concrete ArrayBuffer-backed Buffer so the
        // variable's type (Buffer<ArrayBuffer>) stays compatible with
        // crypto.createHash / GCS upload signatures.
        fileBuffer = Buffer.from(new Uint8Array(converted));
        uploadFilename = file.name.replace(/\.docx$/i, ".pdf");
        uploadMime = "application/pdf";
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        console.error("[upload] docx→pdf conversion failed", {
          file: file.name,
          error: detail,
        });
        results.push({
          fileName: file.name,
          fileId: clientFileId,
          status: "failed",
          error: `Failed to convert .docx to PDF: ${detail}`,
        });
        continue;
      }
    }

    const fileHash = createHash("sha256").update(fileBuffer).digest("hex");

    const { data: duplicateRows, error: duplicateLookupError } =
      await context.supabase
        .from("invoices")
        .select("id, uploaded_at")
        .eq("org_id", context.orgId)
        .eq("location_id", targetLocationId)
        .eq("file_hash", fileHash)
        .not("status", "in", "(cancelled,failed)")
        .gte("uploaded_at", dedupeCutoff)
        .order("uploaded_at", { ascending: false })
        .limit(1);

    if (duplicateLookupError) {
      console.error("[upload] duplicate lookup failed", {
        file: file.name,
        orgId: context.orgId,
        locationId: targetLocationId,
        error: duplicateLookupError,
      });
      results.push({
        fileName: file.name,
        fileId: clientFileId,
        status: "failed",
        error: `Failed duplicate lookup: ${duplicateLookupError.message}`,
      });
      continue;
    }

    const duplicateOf = duplicateRows?.[0]?.id as string | undefined;
    if (duplicateOf) {
      results.push({
        fileName: file.name,
        fileId: clientFileId,
        status: "skipped_duplicate",
        duplicateOf,
        duplicateUploadedAt: duplicateRows[0]?.uploaded_at,
      });

      await appendActivityEvent({
        eventType: "invoice.upload_skipped_duplicate",
        category: "invoice",
        severity: "info",
        resourceType: "invoice",
        notificationPolicy: "none",
        payload: {
          file_name: file.name,
          duplicate_of: duplicateOf,
          location_id: targetLocationId,
          file_hash: fileHash,
          source: "web_upload",
        },
      });
      continue;
    }

    // 1. Generate UUID upfront (matches email intake pattern)
    const invoiceId = crypto.randomUUID();
    // Supabase Storage disallows a number of characters in object keys (spaces,
    // colons, *, ?, etc.). Sanitize the filename for the stored path; the
    // original filename is preserved separately in `original_filename`.
    const safeFileName = uploadFilename
      .normalize("NFKD")
      .replace(/[^\w.-]+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_+|_+$/g, "")
      || "file.pdf";
    const storedPath = `invoices/${invoiceId}/${safeFileName}`;

    // 2. Upload PDF to Supabase Storage (post-conversion for .docx inputs)
    try {
      await uploadFile(storedPath, fileBuffer, uploadMime);
    } catch (err) {
      console.error("[upload] storage upload failed", {
        file: file.name,
        storedPath,
        mime: uploadMime,
        size: fileBuffer.length,
        error: err,
      });
      results.push({
        fileName: file.name,
        fileId: clientFileId,
        status: "failed",
        error: `Failed to upload: ${err instanceof Error ? err.message : String(err)}`,
      });
      continue;
    }

    // 3. Insert invoice record with pre-generated UUID
    const { error: insertError } = await context.supabase
      .from("invoices")
      .insert({
        id: invoiceId,
        org_id: context.orgId,
        location_id: targetLocationId,
        status: "queued",
        source: "web_upload",
        original_filename: file.name,
        stored_path: storedPath,
        uploaded_by: context.appUserId,
        file_hash: fileHash,
        metadata: {},
        progress: 0,
      });

    if (insertError) {
      console.error("[upload] invoice insert failed", {
        file: file.name,
        invoiceId,
        orgId: context.orgId,
        locationId: targetLocationId,
        error: insertError,
      });
      results.push({
        fileName: file.name,
        fileId: clientFileId,
        status: "failed",
        error: `Failed to create invoice: ${insertError.message}`,
      });
      continue;
    }

    // 4. Create processing_jobs record
    const { error: jobError } = await context.supabase
      .from("processing_jobs")
      .insert({
      invoice_id: invoiceId,
      attempt: 1,
      status: "pending",
      metadata: {},
      });

    if (jobError) {
      console.error("[upload] processing_jobs insert failed", {
        file: file.name,
        invoiceId,
        error: jobError,
      });
      await context.supabase
        .from("invoices")
        .update({ status: "uploaded", error_message: `Failed to queue job: ${jobError.message}` })
        .eq("id", invoiceId);
      results.push({
        fileName: file.name,
        fileId: clientFileId,
        invoiceId,
        status: "failed",
        error: `Failed to create processing job: ${jobError.message}`,
      });
      continue;
    }

    // 5. Publish to Pub/Sub so worker picks it up
    try {
      await publishInvoiceProcessing({
        invoice_id: invoiceId,
        org_id: context.orgId,
        attempt: 1,
        source: "web_upload",
      });
    } catch (err) {
      console.error("[upload] Pub/Sub publish failed", {
        file: file.name,
        invoiceId,
        orgId: context.orgId,
        error: err,
      });
      // Revert status so UI shows it wasn't queued
      await context.supabase
        .from("invoices")
        .update({ status: "uploaded" })
        .eq("id", invoiceId);
      results.push({
        fileName: file.name,
        fileId: clientFileId,
        invoiceId,
        status: "failed",
        error: `Failed to publish processing event: ${err instanceof Error ? err.message : String(err)}`,
      });
      continue;
    }

    createdIds.push(invoiceId);
    results.push({
      fileName: file.name,
      fileId: clientFileId,
      invoiceId,
      status: "queued",
    });
  }

  const skippedCount = results.filter(
    (result) => result.status === "skipped_duplicate"
  ).length;
  const failedCount = results.filter(
    (result) => result.status === "failed"
  ).length;

  if (createdIds.length === 0 && skippedCount === 0) {
    return NextResponse.json(
      { error: "All uploads failed", results },
      { status: 500 }
    );
  }

  if (createdIds.length > 0) {
    await appendActivityEvent({
      eventType: "invoice.upload_batch_started",
      category: "invoice",
      severity: "info",
      notificationPolicy: "actor_only",
      payload: {
        count: createdIds.length,
        source: "web_upload",
        file_names: results
          .filter((r) => r.status === "queued")
          .map((r) => r.fileName)
          .slice(0, 10),
      },
    });

    revalidatePath("/invoices");
    revalidatePath("/");
  }

  const responseStatus = createdIds.length > 0 ? 201 : 200;

  return NextResponse.json(
    {
      uploaded: createdIds.length,
      skipped_duplicates: skippedCount,
      failed: failedCount,
      invoiceIds: createdIds,
      results,
    },
    { status: responseStatus }
  );
}
