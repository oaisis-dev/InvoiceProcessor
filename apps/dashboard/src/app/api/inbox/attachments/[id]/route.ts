import { NextRequest, NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/auth/authz";
import { downloadFile } from "@/lib/storage/supabase-storage";
import { createAdminClient } from "@/lib/supabase/admin";
import { getDocumentContentType } from "@/lib/invoice/document-kind";

/**
 * GET /api/inbox/attachments/:id
 * Serves the file for an email attachment by its ID.
 *
 * Email worker writes attachments to org-scoped paths (orgId/inbox/ingestionId/file.pdf)
 * in the vault bucket, not in GCS. Uses the same multi-bucket fallback chain as
 * invoices/[id]/pdf/route.ts so previews work regardless of storage backend.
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

  const storedPath = attachment.stored_path as string;
  const contentType = getDocumentContentType({
    storedPath,
    originalFilename: attachment.filename as string | null | undefined,
  });

  if (/^https?:\/\//i.test(storedPath)) {
    return NextResponse.redirect(storedPath, 307);
  }

  try {
    // Try Supabase storage first (vault for org-scoped paths, invoices for legacy).
    const admin = createAdminClient();
    const candidates: Array<{ bucket: string; path: string }> = storedPath.startsWith("invoices/")
      ? [
          { bucket: "invoices", path: storedPath.replace(/^invoices\//, "") },
          { bucket: "invoices", path: storedPath },
        ]
      : [
          { bucket: "vault", path: storedPath },
          { bucket: "invoices", path: storedPath },
        ];

    let fileBuffer: Buffer | null = null;
    for (const { bucket, path } of candidates) {
      const { data } = await admin.storage.from(bucket).download(path);
      if (data) {
        fileBuffer = Buffer.from(await data.arrayBuffer());
        break;
      }
    }

    if (!fileBuffer) {
      // Last resort: GCS
      try {
        fileBuffer = await downloadFile(storedPath);
      } catch (gcsErr) {
        console.warn(`[inbox/attachments/${id}] GCS fallback failed:`, gcsErr);
        return NextResponse.json(
          { error: "Attachment not found in any storage backend" },
          { status: 404 },
        );
      }
    }

    return new Response(new Uint8Array(fileBuffer), {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (err) {
    console.error("Attachment download failed for %s:", id, err);
    const message = err instanceof Error ? err.message : "Failed to retrieve attachment";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
