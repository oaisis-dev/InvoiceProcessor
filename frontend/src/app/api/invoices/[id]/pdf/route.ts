import { NextRequest, NextResponse } from "next/server";
import { downloadFromGcs } from "@/lib/gcp/storage";
import { assertLocationAccess, requireAuthContext } from "@/lib/authz";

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
    .select("stored_path, location_id")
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

  try {
    const pdfBuffer = await downloadFromGcs(invoice.stored_path);
    return new Response(new Uint8Array(pdfBuffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (err) {
    console.error("PDF download failed for invoice %s:", id, err);
    const message =
      err instanceof Error ? err.message : "Failed to retrieve PDF";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
