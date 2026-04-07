import { NextRequest, NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/auth/authz";
import { getEmailIngestionsCursor } from "@/lib/queries/email-inbox";
import type { InboxCursorFilters, EmailIngestionStatus, InboxSort, InboxOrder, InboxTab } from "@/types/database";

const VALID_STATUSES: EmailIngestionStatus[] = [
  "received", "processing", "completed", "failed", "pending", "other",
];
const VALID_SORTS: InboxSort[] = ["date", "alphabetical", "document_date"];
const VALID_ORDERS: InboxOrder[] = ["asc", "desc"];
const VALID_TABS: InboxTab[] = ["all", "other"];

/**
 * GET /api/inbox — cursor-paginated inbox list for infinite scroll.
 */
export async function GET(request: NextRequest) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;

  const { searchParams } = request.nextUrl;

  const statusParam = searchParams.get("status");
  const status = statusParam && VALID_STATUSES.includes(statusParam as EmailIngestionStatus)
    ? (statusParam as EmailIngestionStatus)
    : undefined;

  const sortParam = searchParams.get("sort");
  const sort = sortParam && VALID_SORTS.includes(sortParam as InboxSort)
    ? (sortParam as InboxSort)
    : "date";

  const orderParam = searchParams.get("order");
  const order = orderParam && VALID_ORDERS.includes(orderParam as InboxOrder)
    ? (orderParam as InboxOrder)
    : "asc";

  const tabParam = searchParams.get("tab");
  const tab = tabParam && VALID_TABS.includes(tabParam as InboxTab)
    ? (tabParam as InboxTab)
    : "all";

  const search = searchParams.get("q") || undefined;
  const cursor = searchParams.get("cursor") || undefined;
  const pageSizeParam = searchParams.get("pageSize");
  const pageSize = pageSizeParam ? Math.min(Math.max(parseInt(pageSizeParam, 10), 1), 100) : 30;

  const filters: InboxCursorFilters = {
    status,
    search,
    sort,
    order,
    tab,
    cursor,
    pageSize,
  };

  try {
    const result = await getEmailIngestionsCursor(filters);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: { message: error instanceof Error ? error.message : "Failed to fetch inbox" } },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/inbox — bulk delete inbox items.
 * Body: { ids: string[] }
 */
export async function DELETE(request: NextRequest) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  let body: { ids?: string[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: { message: "Invalid JSON body" } },
      { status: 400 },
    );
  }

  const { ids } = body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return NextResponse.json(
      { error: { message: "ids must be a non-empty array" } },
      { status: 400 },
    );
  }

  if (ids.length > 100) {
    return NextResponse.json(
      { error: { message: "Cannot delete more than 100 items at once" } },
      { status: 400 },
    );
  }

  const { error } = await context.supabase
    .from("email_ingestions")
    .delete()
    .in("id", ids);

  if (error) {
    return NextResponse.json(
      { error: { message: `Failed to delete: ${error.message}` } },
      { status: 500 },
    );
  }

  return NextResponse.json({ deleted: ids.length });
}
