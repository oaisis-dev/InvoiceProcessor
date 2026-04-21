import { NextRequest, NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/auth/authz";

interface ValueBreakdown {
  totalValue: number;
  totalCount: number;
  approved: { value: number; count: number };
  pending: { value: number; count: number };
  processing: { value: number; count: number };
}

const EMPTY: ValueBreakdown = {
  totalValue: 0,
  totalCount: 0,
  approved: { value: 0, count: 0 },
  pending: { value: 0, count: 0 },
  processing: { value: 0, count: 0 },
};

export async function GET(req: NextRequest) {
  const { context, error } = await requireAuthContext();
  if (error) return error;

  const url = new URL(req.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");

  if (!from || !to) {
    return NextResponse.json(
      { error: { message: "Missing 'from' and 'to' query params" } },
      { status: 400 },
    );
  }

  const { supabase } = context;

  // Try the fast RPC path first (single SQL aggregate)
  const { data: rpcData, error: rpcError } = await supabase.rpc(
    "get_invoice_value_aggregate",
    { p_from: from, p_to: to },
  );

  if (!rpcError && rpcData) {
    const result = (typeof rpcData === "string" ? JSON.parse(rpcData) : rpcData) as ValueBreakdown;
    return NextResponse.json(result);
  }

  // Fallback: row-level fetch (works before migration is applied)
  if (rpcError) {
    console.warn("[total-value] RPC unavailable, using fallback:", rpcError.message);
  }

  const { data, error: dbError } = await supabase
    .from("invoices")
    .select("total_amount, status")
    .gte("uploaded_at", from)
    .lte("uploaded_at", to)
    .not("status", "in", "(failed,cancelled)");

  if (dbError) {
    console.error("[total-value] query failed:", dbError.message);
    return NextResponse.json(EMPTY);
  }

  const rows = data ?? [];
  const result: ValueBreakdown = { ...EMPTY };

  for (const row of rows) {
    const amt = Number(row.total_amount ?? 0);
    result.totalValue += amt;
    result.totalCount++;
    if (row.status === "approved" || row.status === "exported") {
      result.approved.value += amt;
      result.approved.count++;
    } else if (row.status === "ready_for_review") {
      result.pending.value += amt;
      result.pending.count++;
    } else {
      result.processing.value += amt;
      result.processing.count++;
    }
  }

  return NextResponse.json(result);
}
