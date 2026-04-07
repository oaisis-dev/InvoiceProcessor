import { NextRequest, NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/auth/authz";
import { getInboxAttachmentsCursor } from "@/lib/queries/email-inbox";
import type { InboxCursorFilters } from "@/types/database";

/**
 * GET /api/inbox/invoices — returns individual invoice PDFs as flat list items.
 * Each attachment with a stored_path is its own row.
 */
export async function GET(request: NextRequest) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;

  const { searchParams } = request.nextUrl;

  const search = searchParams.get("q") || undefined;
  const cursor = searchParams.get("cursor") || undefined;
  const pageSizeParam = searchParams.get("pageSize");
  const pageSize = pageSizeParam ? Math.min(Math.max(parseInt(pageSizeParam, 10), 1), 100) : 30;

  const filters: InboxCursorFilters = {
    search,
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
