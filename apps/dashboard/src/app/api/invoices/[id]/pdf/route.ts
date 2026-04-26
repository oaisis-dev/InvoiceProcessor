import { NextRequest, NextResponse } from "next/server";
import { downloadFile } from "@/lib/storage/supabase-storage";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertLocationAccess, requireAuthContext } from "@/lib/auth/authz";
import { getDocumentContentType } from "@/lib/invoice/document-kind";
import { convertTiffToPng } from "@/lib/invoice/image-preview";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireAuthContext();
  if (authResult.error) {
    return authResult.error;
  }
  const { context } = authResult;

  const { id } = await params;

  const { data: invoice, error } = await context.supabase
    .from("invoices")
    .select("stored_path, original_filename, location_id")
    .eq("id", id)
    .single();

  if (error || !invoice?.stored_path) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  const locationError = assertLocationAccess(
    context,
    (invoice.location_id as string | null) ?? null
  );
  if (locationError) {
    return locationError;
  }

  const contentType = getDocumentContentType({
    storedPath: invoice.stored_path,
    originalFilename: invoice.original_filename as string | null | undefined,
  });
  const isAbsolutePath = /^https?:\/\//i.test(invoice.stored_path);

  // For browser-native formats, preserve direct redirect behavior when the path is already absolute.
  // TIFF is special-cased below for conversion because many browsers cannot render it directly.
  if (isAbsolutePath && contentType !== "image/tiff") {
    return NextResponse.redirect(invoice.stored_path, 307);
  }

  try {
    let fileBuffer: Buffer;
    if (isAbsolutePath) {
      const upstream = await fetch(invoice.stored_path);
      if (!upstream.ok) {
        throw new Error(
          `Failed to retrieve absolute document URL: ${upstream.status} ${upstream.statusText}`
        );
      }
      const bytes = await upstream.arrayBuffer();
      fileBuffer = Buffer.from(bytes);
    } else {
      // Try Supabase storage first. The stored_path may or may not include the
      // bucket name as a prefix (legacy rows use "invoices/<id>/file.pdf",
      // newer rows use "<org>/inbox/<ing>/file.pdf" in the vault bucket).
      const admin = createAdminClient();
      const storedPath = invoice.stored_path as string;

      // Build a list of (bucket, path) candidates to try in order.
      const candidates: Array<{ bucket: string; path: string }> = [];
      if (storedPath.startsWith("invoices/")) {
        // Legacy web-upload rows — try the "invoices" bucket with prefix stripped
        candidates.push({ bucket: "invoices", path: storedPath.replace(/^invoices\//, "") });
        // Also try the full path (some older rows may store it as-is)
        candidates.push({ bucket: "invoices", path: storedPath });
      } else {
        // Newer rows (org-scoped path) live in the vault bucket
        candidates.push({ bucket: "vault", path: storedPath });
        // Fall back to trying the invoices bucket too
        candidates.push({ bucket: "invoices", path: storedPath });
      }

      let data: Blob | null = null;
      for (const { bucket, path } of candidates) {
        const result = await admin.storage.from(bucket).download(path);
        if (result.data) {
          data = result.data;
          break;
        }
      }

      if (data) {
        fileBuffer = Buffer.from(await data.arrayBuffer());
      } else {
        // Last resort: GCS. Wrap in try/catch because auth can expire locally.
        try {
          fileBuffer = await downloadFile(storedPath);
        } catch (gcsErr) {
          const msg = gcsErr instanceof Error ? gcsErr.message : String(gcsErr);
          console.warn(
            `[invoices/${id}/pdf] GCS fallback failed, no source found:`,
            msg,
          );
          return NextResponse.json(
            { error: "Document not found in any storage backend" },
            { status: 404 },
          );
        }
      }
    }

    let responseBuffer = fileBuffer;
    let responseContentType = contentType;

    if (contentType === "image/tiff") {
      try {
        responseBuffer = await convertTiffToPng(fileBuffer);
        responseContentType = "image/png";
      } catch (conversionErr) {
        console.error(
          "TIFF preview conversion failed for invoice %s; serving original TIFF:",
          id,
          conversionErr
        );
      }
    }

    return new Response(new Uint8Array(responseBuffer), {
      headers: {
        "Content-Type": responseContentType,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (err) {
    console.error("Document download failed for invoice %s:", id, err);
    const message =
      err instanceof Error ? err.message : "Failed to retrieve document";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
