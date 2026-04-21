import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getInboxAttachmentsCursor } from "@/lib/queries/email-inbox";
import type { InboxCursorFilters, InboxSort, InboxOrder } from "@/types/database";

const VALID_SORTS: InboxSort[] = ["date", "alphabetical", "document_date"];
const VALID_ORDERS: InboxOrder[] = ["asc", "desc"];

/**
 * GET /api/inbox/invoices — returns individual invoice PDFs as flat list items.
 * Uses lightweight auth (Clerk session + admin client) to avoid the slow
 * createServerClient() → Clerk getToken() round-trip.
 */
export async function GET(request: NextRequest) {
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
    orgId: user.org_id as string,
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
