import { auth } from "@clerk/nextjs/server";
import { createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { NextRequest, NextResponse } from "next/server";

const MAX_FILES = 20;
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

export async function POST(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = await createServerClient();
  const adminSupabase = createAdminClient();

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
  const errors: string[] = [];

  for (const file of validFiles) {
    // 1. Create invoice record
    const storedPath = `${user.org_id}/${crypto.randomUUID()}/${file.name}`;

    const { data: invoice, error: insertError } = await supabase
      .from("invoices")
      .insert({
        org_id: user.org_id,
        status: "uploaded",
        source: "web_upload",
        original_filename: file.name,
        stored_path: storedPath,
        uploaded_by: user.id,
        metadata: {},
        progress: 0,
      })
      .select("id")
      .single();

    if (insertError || !invoice) {
      errors.push(`Failed to create record for "${file.name}": ${insertError?.message}`);
      continue;
    }

    // 2. Upload file to Supabase Storage (admin client bypasses RLS on storage)
    const fileBuffer = await file.arrayBuffer();
    const { error: uploadError } = await adminSupabase.storage
      .from("invoices")
      .upload(storedPath, fileBuffer, {
        contentType: "application/pdf",
        upsert: false,
      });

    if (uploadError) {
      errors.push(`Failed to upload "${file.name}": ${uploadError.message}`);
      // Clean up the invoice record
      await supabase.from("invoices").delete().eq("id", invoice.id);
      continue;
    }

    // 3. Create processing_jobs record
    const { error: jobError } = await supabase.from("processing_jobs").insert({
      invoice_id: invoice.id,
      attempt: 1,
      status: "pending",
      metadata: {},
    });

    if (jobError) {
      errors.push(`Failed to create processing job for "${file.name}": ${jobError.message}`);
      // The invoice was created and file uploaded; continue anyway
    }

    createdIds.push(invoice.id);
  }

  if (createdIds.length === 0) {
    return NextResponse.json(
      { error: "All uploads failed", details: errors },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      invoice_ids: createdIds,
      ...(errors.length > 0 ? { partial_errors: errors } : {}),
    },
    { status: 201 }
  );
}
