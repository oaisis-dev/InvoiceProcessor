import { createServerClient } from "@/lib/supabase/server";
import type {
  EmailIngestionWithAttachments,
  EmailIngestionFilters,
  InboxCursorFilters,
} from "@/types/database";

const DEFAULT_PAGE = 1;
const DEFAULT_PER_PAGE = 25;
const DEFAULT_CURSOR_PAGE_SIZE = 30;

/**
 * Fetch paginated email ingestion records with their attachments (offset-based).
 * Kept for backwards compatibility.
 */
export async function getEmailIngestions(
  filters: EmailIngestionFilters = {}
): Promise<{ data: EmailIngestionWithAttachments[]; count: number }> {
  const supabase = await createServerClient();

  const page = filters.page ?? DEFAULT_PAGE;
  const perPage = filters.perPage ?? DEFAULT_PER_PAGE;
  const from = (page - 1) * perPage;
  const to = from + perPage - 1;

  let query = supabase
    .from("email_ingestions")
    .select(
      "*, email_attachments(*, invoice:invoices(id, status, vendor_name))",
      { count: "exact" }
    )
    .order("created_at", { ascending: false })
    .range(from, to);

  if (filters.status) {
    query = query.eq("status", filters.status);
  }

  if (filters.search) {
    query = query.or(
      `from_email.ilike.%${filters.search}%,subject.ilike.%${filters.search}%`
    );
  }

  if (filters.dateFrom) {
    query = query.gte("created_at", filters.dateFrom);
  }

  if (filters.dateTo) {
    query = query.lte("created_at", filters.dateTo);
  }

  const { data, count, error } = await query;

  if (error) {
    throw new Error(
      `Failed to fetch email ingestions: ${error.message}`
    );
  }

  return {
    data: (data ?? []) as unknown as EmailIngestionWithAttachments[],
    count: count ?? 0,
  };
}

/**
 * Cursor-based paginated query for infinite scroll.
 * Returns items + nextCursor for the next page.
 */
export async function getEmailIngestionsCursor(
  filters: InboxCursorFilters = {}
): Promise<{
  data: EmailIngestionWithAttachments[];
  nextCursor: string | null;
}> {
  const supabase = await createServerClient();
  const pageSize = filters.pageSize ?? DEFAULT_CURSOR_PAGE_SIZE;
  const sort = filters.sort ?? "date";
  const order = filters.order ?? "asc";

  // Determine sort column and direction
  let sortColumn: string;
  let ascending: boolean;
  switch (sort) {
    case "alphabetical":
      sortColumn = "display_name";
      ascending = order === "asc";
      break;
    case "document_date":
      sortColumn = "received_at";
      ascending = order === "asc";
      break;
    default: // "date"
      sortColumn = "created_at";
      ascending = order === "asc";
      break;
  }

  let query = supabase
    .from("email_ingestions")
    .select(
      "*, email_attachments(*, invoice:invoices(id, status, vendor_name))"
    )
    .order(sortColumn, { ascending })
    .order("id", { ascending })
    .limit(pageSize + 1); // Fetch one extra to check for next page

  // Tab filter
  if (filters.tab === "other") {
    query = query.eq("status", "other");
  } else if (filters.tab === "all" || !filters.tab) {
    query = query.neq("status", "other");
  }

  // Status filter (overrides tab)
  if (filters.status) {
    query = query.eq("status", filters.status);
  }

  // Search
  if (filters.search) {
    query = query.or(
      `from_email.ilike.%${filters.search}%,subject.ilike.%${filters.search}%,display_name.ilike.%${filters.search}%`
    );
  }

  // Cursor-based pagination
  if (filters.cursor) {
    const [cursorDate, cursorId] = filters.cursor.split("|");
    if (cursorDate && cursorId) {
      if (ascending) {
        query = query.or(
          `${sortColumn}.gt.${cursorDate},and(${sortColumn}.eq.${cursorDate},id.gt.${cursorId})`
        );
      } else {
        query = query.or(
          `${sortColumn}.lt.${cursorDate},and(${sortColumn}.eq.${cursorDate},id.lt.${cursorId})`
        );
      }
    }
  }

  const { data, error } = await query;

  if (error) {
    throw new Error(
      `Failed to fetch email ingestions: ${error.message}`
    );
  }

  const items = (data ?? []) as unknown as EmailIngestionWithAttachments[];
  const hasMore = items.length > pageSize;
  const pageItems = hasMore ? items.slice(0, pageSize) : items;

  let nextCursor: string | null = null;
  if (hasMore && pageItems.length > 0) {
    const last = pageItems[pageItems.length - 1]!;
    const cursorValue =
      sortColumn === "display_name"
        ? last.display_name ?? last.created_at
        : sortColumn === "received_at"
          ? last.received_at ?? last.created_at
          : last.created_at;
    nextCursor = `${cursorValue}|${last.id}`;
  }

  return { data: pageItems, nextCursor };
}

/**
 * Fetch individual invoice attachments as flat list items for the inbox.
 * Each attachment becomes its own row with parent ingestion data.
 */
export async function getInboxAttachmentsCursor(
  filters: InboxCursorFilters = {}
): Promise<{
  data: Record<string, unknown>[];
  nextCursor: string | null;
}> {
  const supabase = await createServerClient();
  const pageSize = filters.pageSize ?? DEFAULT_CURSOR_PAGE_SIZE;

  let query = supabase
    .from("email_attachments")
    .select(
      "id, filename, stored_path, status, created_at, email_ingestion_id, vendor_name, amount, currency, invoice_date, invoice_number, is_invoice, invoice:invoices(id, status, vendor_name), ingestion:email_ingestions(id, org_id, from_email, subject, display_name, amount, currency, status, created_at, source)"
    )
    .not("stored_path", "is", null)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(pageSize + 1);

  // Search across ingestion fields
  if (filters.search) {
    query = query.or(
      `filename.ilike.%${filters.search}%,ingestion.display_name.ilike.%${filters.search}%,ingestion.from_email.ilike.%${filters.search}%`
    );
  }

  // Cursor
  if (filters.cursor) {
    const [cursorDate, cursorId] = filters.cursor.split("|");
    if (cursorDate && cursorId) {
      query = query.or(
        `created_at.lt.${cursorDate},and(created_at.eq.${cursorDate},id.lt.${cursorId})`
      );
    }
  }

  const { data, error } = await query;

  if (error) {
    throw new Error(`Failed to fetch inbox attachments: ${error.message}`);
  }

  const items = (data ?? []) as Record<string, unknown>[];
  const hasMore = items.length > pageSize;
  const pageItems = hasMore ? items.slice(0, pageSize) : items;

  let nextCursor: string | null = null;
  if (hasMore && pageItems.length > 0) {
    const last = pageItems[pageItems.length - 1]!;
    nextCursor = `${last.created_at}|${last.id}`;
  }

  return { data: pageItems, nextCursor };
}

/**
 * Fetch a single email ingestion by ID with all attachments and linked invoices.
 */
export async function getEmailIngestionById(
  id: string
): Promise<EmailIngestionWithAttachments | null> {
  const supabase = await createServerClient();

  const { data, error } = await supabase
    .from("email_ingestions")
    .select(
      "*, email_attachments(*, invoice:invoices(id, status, vendor_name))"
    )
    .eq("id", id)
    .single();

  if (error) {
    if (error.code === "PGRST116") {
      return null;
    }
    throw new Error(
      `Failed to fetch email ingestion: ${error.message}`
    );
  }

  return data as unknown as EmailIngestionWithAttachments;
}
