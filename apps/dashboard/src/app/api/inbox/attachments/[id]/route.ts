import { NextRequest, NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/auth/authz";
import { createAdminClient } from "@/lib/supabase/admin";
import { getDocumentContentType } from "@/lib/invoice/document-kind";

/**
 * GET /api/inbox/attachments/:id
 * Serves the file for an email attachment by its ID.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  const { id } = await params;

  const { data: attachment, error } = await context.supabase
    .from("email_attachments")
    .select("stored_path, filename, email_ingestion_id")
    .eq("id", id)
    .single();

  if (error || !attachment?.stored_path) {
    return NextResponse.json({ error: "Attachment not found" }, { status: 404 });
  }

  const contentType = getDocumentContentType({
    storedPath: attachment.stored_path,
    originalFilename: attachment.filename as string | null | undefined,
  });

  const isAbsolutePath = /^https?:\/\//i.test(attachment.stored_path);
  const isGcsPath = attachment.stored_path.startsWith("gs://");

  if (isAbsolutePath) {
    return NextResponse.redirect(attachment.stored_path, 307);
  }

  try {
    let fileBuffer: Buffer;

    if (isGcsPath) {
      const { downloadFromGcs } = await import("@/lib/gcp/storage");
      fileBuffer = await downloadFromGcs(attachment.stored_path);
    } else {
      // Use admin client for Supabase Storage (bypasses RLS)
      const adminClient = createAdminClient();
      let { data, error: downloadError } = await adminClient.storage
        .from("vault")
        .download(attachment.stored_path);

      // Older inbox uploads were mistakenly stored in the "invoices" bucket.
      // Fall back so existing attachments remain previewable during migration.
      if (downloadError || !data) {
        const fallback = await adminClient.storage
          .from("invoices")
          .download(attachment.stored_path);
        data = fallback.data;
        downloadError = fallback.error;
      }

      if (downloadError || !data) {
        throw new Error(downloadError?.message ?? "File not found in storage");
      }

      fileBuffer = Buffer.from(await data.arrayBuffer());
    }

    return new Response(new Uint8Array(fileBuffer), {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (err) {
    console.error("Attachment download failed for %s:", id, err);
    const message =
      err instanceof Error ? err.message : "Failed to retrieve attachment";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
