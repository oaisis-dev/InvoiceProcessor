import { NextRequest, NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/auth/authz";
import { getInvoices } from "@/lib/queries/invoices";
import type { InvoiceFilters, InvoiceSource, InvoiceStatus } from "@/types/database";

const VALID_STATUSES = new Set<InvoiceStatus>([
  "uploaded",
  "queued",
  "processing",
  "ready_for_review",
  "failed",
  "cancelled",
  "approved",
  "exported",
]);

export async function GET(request: NextRequest) {
  const authResult = await requireAuthContext();
  if (authResult.error) {
    return authResult.error;
  }

  const { searchParams } = request.nextUrl;

  const statusParam = searchParams.get("status");
  const source = searchParams.get("source") as InvoiceSource | "all" | null;
  const search = searchParams.get("search");
  const page = searchParams.get("page");
  const limit = searchParams.get("limit");

  // Parse comma-separated statuses and validate each one
  let statuses: InvoiceStatus[] | undefined;
  if (statusParam) {
    statuses = statusParam
      .split(",")
      .map((s) => s.trim())
      .filter((s): s is InvoiceStatus => VALID_STATUSES.has(s as InvoiceStatus));

    if (statuses.length === 0) {
      return NextResponse.json(
        { error: "Invalid status filter" },
        { status: 400 }
      );
    }
  }

  try {
    // When multiple statuses are provided we need to query with .in() instead
    // of .eq(). The getInvoices helper only supports a single status, so for
    // multi-status we call it once per status and merge.  For a single status
    // (or none) we can delegate directly.
    if (statuses && statuses.length > 1) {
      // Fetch each status in parallel, then merge and sort
      const filters: Omit<InvoiceFilters, "status"> = {
        search: search ?? undefined,
        source: source ?? undefined,
        page: page ? parseInt(page, 10) : undefined,
        perPage: limit ? parseInt(limit, 10) : undefined,
      };

      const results = await Promise.all(
        statuses.map((s) => getInvoices({ ...filters, status: s }))
      );

      const allData = results.flatMap((r) => r.data);
      const totalCount = results.reduce((sum, r) => sum + r.count, 0);

      // Sort by uploaded_at descending (matching getInvoices default order)
      allData.sort(
        (a, b) =>
          new Date(b.uploaded_at).getTime() - new Date(a.uploaded_at).getTime()
      );

      // Apply pagination to the merged set
      const perPage = limit ? parseInt(limit, 10) : 25;
      const pageNum = page ? parseInt(page, 10) : 1;
      const start = (pageNum - 1) * perPage;
      const paged = allData.slice(start, start + perPage);

      return NextResponse.json({ data: paged, count: totalCount });
    }

    const filters: InvoiceFilters = {
      status: statuses?.[0],
      search: search ?? undefined,
      source: source ?? undefined,
      page: page ? parseInt(page, 10) : undefined,
      perPage: limit ? parseInt(limit, 10) : undefined,
    };

    const result = await getInvoices(filters);
    return NextResponse.json({ data: result.data, count: result.count });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to fetch invoices";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
