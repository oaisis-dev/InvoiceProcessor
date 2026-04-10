import { NextRequest, NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/auth/authz";
import { getInboxAttachmentsCursor } from "@/lib/queries/email-inbox";
import type { InboxCursorFilters, InboxSort, InboxOrder } from "@/types/database";

const VALID_SORTS: InboxSort[] = ["date", "alphabetical", "document_date"];
const VALID_ORDERS: InboxOrder[] = ["asc", "desc"];

/**
 * GET /api/inbox/invoices — returns individual invoice PDFs as flat list items.
 */
export async function GET(request: NextRequest) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;

  const { searchParams } = request.nextUrl;

  const search = searchParams.get("q") || undefined;
  const cursor = searchParams.get("cursor") || undefined;
  const pageSizeParam = searchParams.get("pageSize");
  const pageSize = pageSizeParam ? Math.min(Math.max(parseInt(pageSizeParam, 10), 1), 100) : 30;

  const sortParam = searchParams.get("sort");
  const sort = sortParam && VALID_SORTS.includes(sortParam as InboxSort)
    ? (sortParam as InboxSort)
    : "date";

  const orderParam = searchParams.get("order");
  const order = orderParam && VALID_ORDERS.includes(orderParam as InboxOrder)
    ? (orderParam as InboxOrder)
    : "asc";

  const filters: InboxCursorFilters = {
    orgId: authResult.context.orgId,
    search,
    sort,
    order,
    cursor,
    pageSize,
  };

  try {
    const result = await getInboxAttachmentsCursor(filters);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: { message: error instanceof Error ? error.message : "Failed to fetch invoices" } },
      { status: 500 },
    );
  }
}
