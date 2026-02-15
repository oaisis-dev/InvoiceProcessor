import { auth } from "@clerk/nextjs/server";
import { createServerClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";
import { downloadFromGcs } from "@/lib/gcp/storage";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const supabase = await createServerClient();

  // RLS-scoped query ensures user can only access their org's invoices
  const { data: invoice, error } = await supabase
    .from("invoices")
    .select("stored_path")
    .eq("id", id)
    .single();

  if (error || !invoice?.stored_path) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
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
