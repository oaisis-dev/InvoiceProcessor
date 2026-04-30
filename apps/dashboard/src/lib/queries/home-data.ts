import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentAppUser } from "@/lib/queries/settings";

/**
 * Fetch active email account counts grouped by provider, scoped to the
 * caller's org.
 */
export const getEmailAccountSummary = cache(
  async (): Promise<
    { provider: "gmail" | "microsoft" | "imap"; count: number }[]
  > => {
    try {
      const user = await getCurrentAppUser();
      if (!user?.org_id) return [];
      const supabase = createAdminClient();
      const { data } = await supabase
        .from("email_accounts")
        .select("provider")
        .eq("org_id", user.org_id)
        .eq("is_active", true);

      if (!data || data.length === 0) return [];

      const counts = new Map<string, number>();
      for (const row of data) {
        const p = row.provider as string;
        counts.set(p, (counts.get(p) ?? 0) + 1);
      }

      return Array.from(counts.entries()).map(([provider, count]) => ({
        provider: provider as "gmail" | "microsoft" | "imap",
        count,
      }));
    } catch {
      return [];
    }
  },
);

/**
 * Fetch the most recent email sync timestamp for the caller's org.
 */
export const getLastEmailSync = cache(
  async (): Promise<string | null> => {
    try {
      const user = await getCurrentAppUser();
      if (!user?.org_id) return null;
      const supabase = createAdminClient();
      const { data } = await supabase
        .from("email_ingestions")
        .select("received_at")
        .eq("org_id", user.org_id)
        .order("received_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      return (data?.received_at as string) ?? null;
    } catch {
      return null;
    }
  },
);

/**
 * Compute template coverage from the caller's org_canonical_fields.
 */
export const getTemplateCoverage = cache(
  async (): Promise<{
    filename: string | null;
    fieldsMapped: number;
    fieldsUnmapped: number;
    coveragePercent: number;
  }> => {
    try {
      const user = await getCurrentAppUser();
      if (!user?.org_id) {
        return { filename: null, fieldsMapped: 0, fieldsUnmapped: 0, coveragePercent: 0 };
      }
      const supabase = createAdminClient();
      const { data } = await supabase
        .from("org_canonical_fields")
        .select("is_active, show_in_export")
        .eq("org_id", user.org_id)
        .eq("is_active", true);

      if (!data || data.length === 0) {
        return { filename: null, fieldsMapped: 0, fieldsUnmapped: 0, coveragePercent: 0 };
      }

      const mapped = data.filter((f) => f.show_in_export).length;
      const unmapped = data.length - mapped;
      const coverage = data.length > 0 ? Math.round((mapped / data.length) * 100) : 0;

      return {
        filename: "Custom Template",
        fieldsMapped: mapped,
        fieldsUnmapped: unmapped,
        coveragePercent: coverage,
      };
    } catch {
      return { filename: null, fieldsMapped: 0, fieldsUnmapped: 0, coveragePercent: 0 };
    }
  },
);

/**
 * Fetch the most recent export info for the caller's org.
 */
export const getLastExport = cache(
  async (): Promise<{
    date: string;
    count: number;
    filename: string;
  } | null> => {
    try {
      const user = await getCurrentAppUser();
      if (!user?.org_id) return null;
      const supabase = createAdminClient();

      const [latestResult, countResult] = await Promise.all([
        supabase
          .from("invoices")
          .select("exported_at")
          .eq("org_id", user.org_id)
          .eq("status", "exported")
          .not("exported_at", "is", null)
          .order("exported_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from("invoices")
          .select("id", { head: true, count: "exact" })
          .eq("org_id", user.org_id)
          .eq("status", "exported"),
      ]);

      const exportedAt = latestResult.data?.exported_at as string | undefined;
      if (!exportedAt) return null;

      const date = new Date(exportedAt).toISOString().slice(0, 10);
      return {
        date: exportedAt,
        count: countResult.count ?? 0,
        filename: `invoices-${date}.xlsx`,
      };
    } catch {
      return null;
    }
  },
);

export interface InvoiceValueBreakdown {
  totalValue: number;
  totalCount: number;
  approved: { value: number; count: number };
  pending: { value: number; count: number };
  processing: { value: number; count: number };
}

/**
 * Fetch invoice value totals for the current month.
 * Uses the `get_invoice_value_aggregate` RPC for a single-query aggregate,
 * with a row-level fallback if the migration hasn't been applied yet.
 */
export const getInvoiceValueThisMonth = cache(
  async (): Promise<InvoiceValueBreakdown> => {
    const empty: InvoiceValueBreakdown = {
      totalValue: 0,
      totalCount: 0,
      approved: { value: 0, count: 0 },
      pending: { value: 0, count: 0 },
      processing: { value: 0, count: 0 },
    };

    try {
      const user = await getCurrentAppUser();
      if (!user?.org_id) return empty;

      const supabase = createAdminClient();

      const monthStart = new Date();
      monthStart.setDate(1);
      monthStart.setHours(0, 0, 0, 0);
      const now = new Date();

      // Try fast RPC path
      const { data: rpcData, error: rpcError } = await supabase.rpc(
        "get_invoice_value_aggregate",
        {
          p_org_id: user.org_id,
          p_from: monthStart.toISOString(),
          p_to: now.toISOString(),
        },
      );

      if (!rpcError && rpcData) {
        return (typeof rpcData === "string" ? JSON.parse(rpcData) : rpcData) as InvoiceValueBreakdown;
      }

      // Fallback: row-level aggregation, scoped to the caller's org.
      const { data } = await supabase
        .from("invoices")
        .select("total_amount, status")
        .eq("org_id", user.org_id)
        .gte("uploaded_at", monthStart.toISOString())
        .not("status", "in", "(failed,cancelled)");

      if (!data || data.length === 0) return empty;

      let totalValue = 0;
      let approvedValue = 0;
      let pendingValue = 0;
      let processingValue = 0;
      let approvedCount = 0;
      let pendingCount = 0;
      let processingCount = 0;

      for (const row of data) {
        const amt = Number(row.total_amount ?? 0);
        totalValue += amt;
        if (row.status === "approved" || row.status === "exported") {
          approvedValue += amt;
          approvedCount++;
        } else if (
          row.status === "ready_for_review" ||
          row.status === "needs_manual_review"
        ) {
          pendingValue += amt;
          pendingCount++;
        } else {
          processingValue += amt;
          processingCount++;
        }
      }

      return {
        totalValue,
        totalCount: data.length,
        approved: { value: approvedValue, count: approvedCount },
        pending: { value: pendingValue, count: pendingCount },
        processing: { value: processingValue, count: processingCount },
      };
    } catch {
      return empty;
    }
  },
);
