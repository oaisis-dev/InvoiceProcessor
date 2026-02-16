import { auth } from "@clerk/nextjs/server";
import { createServerClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";
import { uploadToGcs } from "@/lib/gcp/storage";
import { publishInvoiceProcessing } from "@/lib/gcp/pubsub";

const MAX_FILES = 20;
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

type UploadResultItem = {
  fileName: string;
  invoiceId?: string;
  status: "queued" | "failed";
  error?: string;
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

  // ---------- Validate all files upfront -----------
  const validFiles: File[] = [];
  for (const entry of files) {
    if (!(entry instanceof File)) {
      return NextResponse.json(
        { error: "Each entry in 'files' must be a file" },
        { status: 400 }
      );
    }

    if (entry.type !== "application/pdf") {
      return NextResponse.json(
        { error: `File "${entry.name}" is not a PDF` },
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

  // ---------- Process each file -----------
  const createdIds: string[] = [];
  const results: UploadResultItem[] = [];

  for (const file of validFiles) {
    // 1. Generate UUID upfront (matches email intake pattern)
    const invoiceId = crypto.randomUUID();
    const storedPath = `invoices/${invoiceId}/${file.name}`;

    // 2. Upload PDF to GCS
    const fileBuffer = Buffer.from(await file.arrayBuffer());
    try {
      await uploadToGcs(storedPath, fileBuffer, "application/pdf");
    } catch (err) {
      results.push({
        fileName: file.name,
        status: "failed",
        error: `Failed to upload: ${err instanceof Error ? err.message : String(err)}`,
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
      results.push({
        fileName: file.name,
        status: "failed",
        error: `Failed to create invoice: ${insertError.message}`,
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
      await supabase
        .from("invoices")
        .update({ status: "uploaded", error_message: `Failed to queue job: ${jobError.message}` })
        .eq("id", invoiceId);
      results.push({
        fileName: file.name,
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
      results.push({
        fileName: file.name,
        invoiceId,
        status: "failed",
        error: `Failed to publish processing event: ${err instanceof Error ? err.message : String(err)}`,
      });
      continue;
    }

    createdIds.push(invoiceId);
    results.push({
      fileName: file.name,
      invoiceId,
      status: "queued",
    });
  }

  if (createdIds.length === 0) {
    return NextResponse.json(
      { error: "All uploads failed", results },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      uploaded: createdIds.length,
      invoiceIds: createdIds,
      results,
    },
    { status: 201 }
  );
}
