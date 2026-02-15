import { createServerClient } from "@/lib/supabase/server";
import type {
  Invoice,
  InvoiceWithLineItems,
  InvoiceLineItem,
  InvoiceFilters,
  DashboardStats,
  DuplicateGroupMember,
  DuplicateStatus,
  InvoiceStatus,
} from "@/types/database";

const DEFAULT_PAGE = 1;
const DEFAULT_PER_PAGE = 25;

/**
 * Fetch a paginated, filterable list of invoices for the current org.
 * RLS ensures only the caller's org rows are returned.
 */
export async function getInvoices(
  filters: InvoiceFilters = {}
): Promise<{ data: Invoice[]; count: number }> {
  const supabase = await createServerClient();

  const page = filters.page ?? DEFAULT_PAGE;
  const perPage = filters.perPage ?? DEFAULT_PER_PAGE;
  const from = (page - 1) * perPage;
  const to = from + perPage - 1;

  let query = supabase
    .from("invoices")
    .select("*", { count: "exact" })
    .order("uploaded_at", { ascending: false })
    .range(from, to);

  if (filters.status) {
    query = query.eq("status", filters.status);
  }

  if (filters.vendor) {
    query = query.ilike("vendor_name", `%${filters.vendor}%`);
  }

  if (filters.search) {
    // Search across vendor name, invoice number, and original filename
    query = query.or(
      `vendor_name.ilike.%${filters.search}%,invoice_number.ilike.%${filters.search}%,original_filename.ilike.%${filters.search}%`
    );
  }

  if (filters.source && filters.source !== "all") {
    query = query.eq("source", filters.source);
  }

  if (filters.duplicateStatus) {
    query = query.eq("duplicate_status", filters.duplicateStatus);
  }

  if (filters.dateFrom) {
    query = query.gte("invoice_date", filters.dateFrom);
  }

  if (filters.dateTo) {
    query = query.lte("invoice_date", filters.dateTo);
  }

  const { data, count, error } = await query;

  if (error) {
    throw new Error(`Failed to fetch invoices: ${error.message}`);
  }

  return {
    data: (data ?? []) as Invoice[],
    count: count ?? 0,
  };
}

/**
 * Fetch a single invoice by ID including its line items.
 * For email-sourced invoices, also resolves email context
 * (from_email, subject, received_at) via the email_attachments -> email_ingestions join.
 */
export async function getInvoiceById(
  id: string
): Promise<InvoiceWithLineItems | null> {
  const supabase = await createServerClient();

  // Fetch invoice and line items in parallel
  const [invoiceResult, lineItemsResult] = await Promise.all([
    supabase.from("invoices").select("*").eq("id", id).single(),
    supabase
      .from("invoice_line_items")
      .select("*")
      .eq("invoice_id", id)
      .order("sort_order", { ascending: true }),
  ]);

  if (invoiceResult.error) {
    if (invoiceResult.error.code === "PGRST116") {
      // Row not found
      return null;
    }
    throw new Error(`Failed to fetch invoice: ${invoiceResult.error.message}`);
  }

  if (lineItemsResult.error) {
    throw new Error(
      `Failed to fetch line items: ${lineItemsResult.error.message}`
    );
  }

  const invoice = invoiceResult.data as Invoice;
  const lineItems = (lineItemsResult.data ?? []) as InvoiceLineItem[];

  const result: InvoiceWithLineItems = {
    ...invoice,
    line_items: lineItems,
  };

  // For invoices with a duplicate group, fetch group members
  if (invoice.duplicate_group_id) {
    const { data: groupMembers } = await supabase
      .from("invoices")
      .select(
        "id, vendor_name, invoice_number, invoice_date, total_amount, status, source, duplicate_status, uploaded_at"
      )
      .eq("duplicate_group_id", invoice.duplicate_group_id)
      .neq("id", invoice.id)
      .order("uploaded_at", { ascending: true });

    if (groupMembers) {
      result.duplicate_group = groupMembers as DuplicateGroupMember[];
    }
  }

  // For email-sourced invoices, resolve the email context
  if (invoice.source === "email") {
    const { data: attachment } = await supabase
      .from("email_attachments")
      .select(
        "email_ingestion_id, email_ingestions(from_email, subject, received_at)"
      )
      .eq("invoice_id", id)
      .limit(1)
      .single();

    if (attachment) {
      // Supabase returns the joined data nested under the FK name
      const ingestion = attachment.email_ingestions as unknown as {
        from_email: string;
        subject: string;
        received_at: string;
      } | null;

      if (ingestion) {
        result.email_context = {
          from_email: ingestion.from_email,
          subject: ingestion.subject,
          received_at: ingestion.received_at,
        };
      }
    }
  }

  return result;
}

/**
 * Aggregate invoice counts by status for the dashboard stats.
 * Uses a single query with conditional counting.
 */
export async function getDashboardStats(): Promise<DashboardStats> {
  const supabase = await createServerClient();

  // Fetch all invoices with just the status column (lightweight)
  const { data, error } = await supabase
    .from("invoices")
    .select("status, uploaded_at, duplicate_status");

  if (error) {
    throw new Error(`Failed to fetch dashboard stats: ${error.message}`);
  }

  const rows = (data ?? []) as Pick<
    Invoice,
    "status" | "uploaded_at" | "duplicate_status"
  >[];

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayISO = todayStart.toISOString();

  const stats: DashboardStats = {
    total: rows.length,
    pending: 0,
    approved: 0,
    failed: 0,
    queued: 0,
    exported: 0,
    processed_today: 0,
    suspected_duplicates: 0,
  };

  const pendingStatuses: InvoiceStatus[] = [
    "uploaded",
    "processing",
    "ready_for_review",
  ];

  for (const row of rows) {
    if (pendingStatuses.includes(row.status)) stats.pending++;
    if (row.status === "approved") stats.approved++;
    if (row.status === "failed") stats.failed++;
    if (row.status === "queued") stats.queued++;
    if (row.status === "exported") stats.exported++;
    if (row.uploaded_at >= todayISO) stats.processed_today++;
    if (row.duplicate_status === "suspected") stats.suspected_duplicates++;
  }

  return stats;
}
