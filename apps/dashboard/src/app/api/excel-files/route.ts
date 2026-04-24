import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { createAdminClient } from "@/lib/supabase/admin";

interface ExcelFileEntry {
  id: string;
  filename: string;
  invoice_count: number;
  total_amount: number | null;
  file_size: number | null;
  created_at: string;
  invoice_ids: string[];
}

export async function GET() {
  // Lightweight auth — just verify Clerk session + look up org_id via admin client.
  // Skips the slow createServerClient() → Clerk getToken() round-trip.
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createAdminClient();

  const { data: user } = await supabase
    .from("users")
    .select("org_id")
    .or(`external_id.eq.${userId},clerk_dev_id.eq.${userId},clerk_prod_id.eq.${userId}`)
    .maybeSingle();

  if (!user?.org_id) {
    return NextResponse.json({ error: "User not found" }, { status: 403 });
  }

  const orgId = user.org_id as string;

  // Fetch both sources in parallel
  const [exportsResult, invoicesResult] = await Promise.all([
    supabase
      .from("excel_exports")
      .select("id, filename, invoice_count, total_amount, file_size, created_at, invoice_ids")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("invoices")
      .select("id, vendor_name, invoice_number, total_amount, exported_at")
      .eq("org_id", orgId)
      .not("exported_at", "is", null)
      .order("exported_at", { ascending: false })
      .limit(500),
  ]);

  const entries: ExcelFileEntry[] = [];
  const seenInvoiceIds = new Set<string>();

  if (!exportsResult.error && exportsResult.data) {
    for (const row of exportsResult.data) {
      const entry = row as ExcelFileEntry;
      entries.push(entry);
      for (const id of (entry.invoice_ids ?? [])) {
        seenInvoiceIds.add(id);
      }
    }
  }

  const invoices = invoicesResult.data as Array<{
    id: string;
    total_amount: number | null;
    exported_at: string | null;
  }> | null;

  if (invoices && invoices.length > 0) {
    const remaining = invoices.filter((inv) => !seenInvoiceIds.has(inv.id));
    if (remaining.length > 0) {
      const groups = new Map<string, typeof remaining>();
      for (const inv of remaining) {
        const key = inv.exported_at ?? "unknown";
        const group = groups.get(key) ?? [];
        group.push(inv);
        groups.set(key, group);
      }
      for (const [timestamp, invs] of groups) {
        const date = timestamp !== "unknown"
          ? new Date(timestamp).toISOString().slice(0, 10)
          : "unknown";
        entries.push({
          id: `legacy-${timestamp}`,
          filename: `invoices-${date}.xlsx`,
          invoice_count: invs.length,
          total_amount: invs.reduce((s, i) => s + (i.total_amount ?? 0), 0),
          file_size: null,
          created_at: timestamp,
          invoice_ids: invs.map((i) => i.id),
        });
      }
    }
  }

  entries.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  // Prefetch invoice details for all exports so the client doesn't need per-card fetches
  const allInvoiceIds = [...new Set(entries.flatMap((e) => e.invoice_ids))];
  const invoiceMap: Record<string, unknown> = {};

  if (allInvoiceIds.length > 0) {
    const { data: invoiceDetails } = await supabase
      .from("invoices")
      .select("id, vendor_name, invoice_number, invoice_date, total_amount, status, original_filename")
      .eq("org_id", orgId)
      .in("id", allInvoiceIds.slice(0, 1000));

    if (invoiceDetails) {
      for (const inv of invoiceDetails) {
        invoiceMap[inv.id as string] = inv;
      }
    }
  }

  return NextResponse.json({ entries, invoiceMap });
}
