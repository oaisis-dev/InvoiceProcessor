import { createServerClient } from "@/lib/supabase/server";
import type {
  ProcessingJobWithInvoice,
  ProcessingHistoryFilters,
} from "@/types/database";

const DEFAULT_PAGE = 1;
const DEFAULT_PER_PAGE = 25;

/**
 * Fetch paginated processing job history, joined with invoice summary fields.
 * RLS on processing_jobs checks the parent invoice's org_id.
 */
export async function getProcessingHistory(
  filters: ProcessingHistoryFilters = {}
): Promise<{ data: ProcessingJobWithInvoice[]; count: number }> {
  const supabase = await createServerClient();

  const page = filters.page ?? DEFAULT_PAGE;
  const perPage = filters.perPage ?? DEFAULT_PER_PAGE;
  const from = (page - 1) * perPage;
  const to = from + perPage - 1;

  let query = supabase
    .from("processing_jobs")
    .select(
      "*, invoice:invoices!inner(vendor_name, invoice_number, source)",
      { count: "exact" }
    )
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to);

  if (filters.status) {
    query = query.eq("status", filters.status);
  }

  if (filters.invoiceId) {
    query = query.eq("invoice_id", filters.invoiceId);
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
      `Failed to fetch processing history: ${error.message}`
    );
  }

  // Supabase returns the joined invoice as an object under the `invoice` key
  const jobs = (data ?? []) as unknown as ProcessingJobWithInvoice[];

  return {
    data: jobs,
    count: count ?? 0,
  };
}
