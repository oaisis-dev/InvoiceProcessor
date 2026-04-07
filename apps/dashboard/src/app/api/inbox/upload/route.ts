import { NextRequest, NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/auth/authz";

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
const MAX_FILES = 25;
const ALLOWED_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/avif",
];

/**
 * POST /api/inbox/upload — upload files directly to the inbox.
 * Creates email_ingestion records with source='upload' and status='pending'.
 */
export async function POST(request: NextRequest) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: { message: "Expected multipart form data" } },
      { status: 400 },
    );
  }

  const files = formData.getAll("files") as File[];
  if (files.length === 0) {
    return NextResponse.json(
      { error: { message: "No files provided" } },
      { status: 400 },
    );
  }

  if (files.length > MAX_FILES) {
    return NextResponse.json(
      { error: { message: `Maximum ${MAX_FILES} files allowed per upload` } },
      { status: 400 },
    );
  }

  // Validate files
  for (const file of files) {
    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: { message: `File "${file.name}" exceeds 5MB limit` } },
        { status: 400 },
      );
    }
    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json(
        { error: { message: `File "${file.name}" has unsupported type: ${file.type}` } },
        { status: 400 },
      );
    }
  }

  const created: string[] = [];

  for (const file of files) {
    // Create ingestion record with source='upload'
    const { data, error } = await context.supabase
      .from("email_ingestions")
      .insert({
        org_id: context.orgId,
        location_id: context.locationId,
        message_id: `upload_${crypto.randomUUID()}`,
        from_email: "upload",
        subject: file.name,
        status: "pending",
        source: "upload",
        display_name: file.name,
        content_type: file.type,
        attachment_count: 1,
      })
      .select("id")
      .single();

    if (error) {
      console.error(`Failed to create ingestion for ${file.name}:`, error.message);
      continue;
    }

    const ingestionId = (data as Record<string, unknown>).id as string;

    // Upload file to Supabase storage
    const storagePath = `${context.orgId}/inbox/${ingestionId}/${file.name}`;
    const arrayBuffer = await file.arrayBuffer();
    const { error: uploadError } = await context.supabase.storage
      .from("invoices")
      .upload(storagePath, arrayBuffer, {
        contentType: file.type,
        upsert: false,
      });

    if (uploadError) {
      console.error(`Failed to upload ${file.name}:`, uploadError.message);
      // Update status to failed
      await context.supabase
        .from("email_ingestions")
        .update({ status: "failed", error_message: uploadError.message })
        .eq("id", ingestionId);
      continue;
    }

    // Create attachment record
    await context.supabase
      .from("email_attachments")
      .insert({
        id: crypto.randomUUID(),
        email_ingestion_id: ingestionId,
        filename: file.name,
        status: "queued",
        stored_path: storagePath,
      });

    // Update ingestion with file path
    await context.supabase
      .from("email_ingestions")
      .update({
        file_path: [storagePath],
        status: "processing",
      })
      .eq("id", ingestionId);

    created.push(ingestionId);
  }

  return NextResponse.json({ created, count: created.length });
}
