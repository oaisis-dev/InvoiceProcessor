import { auth } from "@clerk/nextjs/server";
import { createServerClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";
import { uploadToGcs } from "@/lib/gcp/storage";
import { publishInvoiceProcessing } from "@/lib/gcp/pubsub";

const MAX_FILES = 20;
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

type UploadResultItem = {
  id: string | null;
  file_id: string | null;
  filename: string;
  status: "queued" | "failed";
  reason: string | null;
};

export async function POST(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = await createServerClient();

  // ---------- Look up internal user & org -----------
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

  const fileIds = formData.getAll("file_ids").map((entry) => String(entry));

  type ValidFileEntry = {
    file: File;
    fileId: string | null;
  };

  // ---------- Validate all files -----------
  const validFiles: ValidFileEntry[] = [];
  const results: UploadResultItem[] = [];
  const errors: string[] = [];

  for (let index = 0; index < files.length; index++) {
    const entry = files[index];
    const fileId = fileIds[index] ?? null;

    if (!(entry instanceof File)) {
      const reason = "Each entry in 'files' must be a file";
      results.push({
        id: null,
        file_id: fileId,
        filename: `file-${index + 1}`,
        status: "failed",
        reason,
      });
      errors.push(reason);
      continue;
    }

    if (entry.type !== "application/pdf") {
      const reason = `File "${entry.name}" is not a PDF`;
      results.push({
        id: null,
        file_id: fileId,
        filename: entry.name,
        status: "failed",
        reason,
      });
      errors.push(reason);
      continue;
    }

    if (entry.size > MAX_FILE_SIZE) {
      const reason = `File "${entry.name}" exceeds the 10 MB size limit`;
      results.push({
        id: null,
        file_id: fileId,
        filename: entry.name,
        status: "failed",
        reason,
      });
      errors.push(reason);
      continue;
    }

    validFiles.push({ file: entry, fileId });
  }

  // ---------- Process each valid file -----------
  const createdIds: string[] = [];

  for (const { file, fileId } of validFiles) {
    // 1. Generate UUID upfront (matches email intake pattern)
    const invoiceId = crypto.randomUUID();
    const storedPath = `invoices/${invoiceId}/${file.name}`;

    // 2. Upload PDF to GCS
    const fileBuffer = Buffer.from(await file.arrayBuffer());
    try {
      await uploadToGcs(storedPath, fileBuffer, "application/pdf");
    } catch (err) {
      const reason = `Failed to upload "${file.name}": ${err instanceof Error ? err.message : String(err)}`;
      errors.push(reason);
      results.push({
        id: null,
        file_id: fileId,
        filename: file.name,
        status: "failed",
        reason,
      });
      continue;
    }

    // 3. Insert invoice record with pre-generated UUID
    const { error: insertError } = await supabase
      .from("invoices")
      .insert({
        id: invoiceId,
        org_id: user.org_id,
        status: "queued",
        source: "web_upload",
        original_filename: file.name,
        stored_path: storedPath,
        uploaded_by: user.id,
        metadata: {},
        progress: 0,
      });

    if (insertError) {
      const reason = `Failed to create record for "${file.name}": ${insertError.message}`;
      errors.push(reason);
      results.push({
        id: null,
        file_id: fileId,
        filename: file.name,
        status: "failed",
        reason,
      });
      continue;
    }

    // 4. Create processing_jobs record
    const { error: jobError } = await supabase.from("processing_jobs").insert({
      invoice_id: invoiceId,
      attempt: 1,
      status: "pending",
      metadata: {},
    });

    if (jobError) {
      const reason = `Failed to create processing job for "${file.name}": ${jobError.message}`;
      errors.push(reason);
      results.push({
        id: null,
        file_id: fileId,
        filename: file.name,
        status: "failed",
        reason,
      });
      continue;
    }

    // 5. Publish to Pub/Sub so worker picks it up
    try {
      await publishInvoiceProcessing({
        invoice_id: invoiceId,
        org_id: user.org_id,
        attempt: 1,
        source: "web_upload",
      });
    } catch (err) {
      // Revert status so UI shows it wasn't queued
      await supabase
        .from("invoices")
        .update({ status: "uploaded" })
        .eq("id", invoiceId);
      const reason = `Failed to queue "${file.name}" for processing: ${err instanceof Error ? err.message : String(err)}`;
      errors.push(reason);
      results.push({
        id: invoiceId,
        file_id: fileId,
        filename: file.name,
        status: "failed",
        reason,
      });
      continue;
    }

    results.push({
      id: invoiceId,
      file_id: fileId,
      filename: file.name,
      status: "queued",
      reason: null,
    });
    createdIds.push(invoiceId);
  }

  return NextResponse.json(
    {
      uploaded: createdIds.length,
      invoiceIds: createdIds,
      accepted: createdIds.length,
      rejected: results.length - createdIds.length,
      results,
      ...(errors.length > 0 ? { partial_errors: errors } : {}),
    },
    { status: createdIds.length > 0 ? 201 : 200 }
  );
}
