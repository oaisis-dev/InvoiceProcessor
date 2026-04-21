import { NextRequest, NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/auth/authz";

export async function GET(req: NextRequest) {
  const { context, error } = await requireAuthContext();
  if (error) return error;

  const idsParam = req.nextUrl.searchParams.get("ids");
  if (!idsParam) {
    return NextResponse.json([], { status: 200 });
  }

  const ids = idsParam.split(",").filter(Boolean).slice(0, 500);
  if (ids.length === 0) {
    return NextResponse.json([]);
  }

  const { supabase } = context;

  const { data, error: dbError } = await supabase
    .from("invoices")
    .select(
      "id, vendor_name, invoice_number, invoice_date, total_amount, status, original_filename",
    )
    .in("id", ids)
    .order("uploaded_at", { ascending: false });

  if (dbError) {
    console.error("[excel-files/invoices] query failed:", dbError.message);
    return NextResponse.json([]);
  }

  return NextResponse.json(data ?? []);
}
