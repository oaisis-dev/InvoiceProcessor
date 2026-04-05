import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { getInvoices } from "@/lib/queries/invoices";

export async function GET(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";

  if (!q) {
    return NextResponse.json({ invoices: [] });
  }

  try {
    const { data } = await getInvoices({ search: q, perPage: 8 });
    return NextResponse.json({
      invoices: data.map((inv) => ({
        id: inv.id,
        invoice_number: inv.invoice_number,
        vendor_name: inv.vendor_name,
        status: inv.status,
        original_filename: inv.original_filename,
        invoice_date: inv.invoice_date,
        total_amount: inv.total_amount,
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Search failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
