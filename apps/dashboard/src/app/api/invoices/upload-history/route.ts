import { NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/auth/authz";

/**
 * GET /api/invoices/upload-history
 *
 * Returns web-upload invoices ordered by uploaded_at desc, plus a daily
 * aggregated count for the chart.
 */
export async function GET() {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  const { data, error } = await context.supabase
    .from("invoices")
    .select("id, vendor_name, original_filename, total_amount, status, uploaded_at")
    .eq("source", "web_upload")
    .order("uploaded_at", { ascending: false })
    .limit(100);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const rows = data ?? [];

  // Build a per-day count for the last 30 days
  const now = new Date();
  const days: { date: string; count: number }[] = [];
  for (let i = 29; i >= 0; i -= 1) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const iso = d.toISOString().slice(0, 10);
    days.push({ date: iso, count: 0 });
  }
  const byDate = new Map(days.map((d) => [d.date, d]));
  for (const inv of rows) {
    const ts = inv.uploaded_at as string | null;
    if (!ts) continue;
    const day = ts.slice(0, 10);
    const bucket = byDate.get(day);
    if (bucket) bucket.count += 1;
  }

  return NextResponse.json({
    chart: days,
    history: rows,
  });
}
