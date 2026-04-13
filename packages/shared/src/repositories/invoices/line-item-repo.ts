import type { SupabaseClientManager } from "../../db.js";
import type { LineItem } from "../../models.js";

const TABLE = "invoice_line_items";

export class LineItemRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async bulkUpsert(
    invoiceId: string,
    items: Record<string, unknown>[],
  ): Promise<number> {
    const { data, error } = await this.db.client.rpc("upsert_line_items", {
      p_invoice_id: invoiceId,
      p_items: items,
    });
    if (error) throw error;
    const count = typeof data === "number" ? data : 0;
    return count;
  }

  async hasClassifiedItems(invoiceId: string): Promise<boolean> {
    const { count, error } = await this.db.client
      .from(TABLE)
      .select("id", { count: "exact", head: true })
      .eq("invoice_id", invoiceId)
      .not("category", "is", null);
    if (error) throw error;
    return (count ?? 0) > 0;
  }

  async getByInvoiceId(invoiceId: string): Promise<LineItem[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("invoice_id", invoiceId)
      .order("sort_order");
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async updateNormalization(
    lineItemId: string,
    normalizedPayload: Record<string, unknown>,
    unresolvedLabels: string[],
    excludedLabels: string[],
    matchedMappingIds: string[],
    normalizationStatus: string = "completed",
    account: number | null = null,
    subAccount: number | null = null,
  ): Promise<void> {
    const payload: Record<string, unknown> = {
      normalized_payload: normalizedPayload,
      unresolved_labels: unresolvedLabels,
      excluded_labels: excludedLabels,
      matched_mapping_ids: matchedMappingIds,
      normalization_status: normalizationStatus,
      account,
      sub_account: subAccount,
    };
    const { error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("id", lineItemId);
    if (error) throw error;
  }
}

function toModel(row: Record<string, unknown>): LineItem {
  return {
    id: row.id as string,
    invoice_id: row.invoice_id as string,
    sort_order: row.sort_order as number,
    quantity: row.quantity != null ? Number(row.quantity) : null,
    size: (row.size as string) ?? null,
    unit: (row.unit as string) ?? null,
    description: (row.description as string) ?? null,
    item_code: (row.item_code as string) ?? null,
    unit_price: row.unit_price != null ? Number(row.unit_price) : null,
    extended_price:
      row.extended_price != null ? Number(row.extended_price) : null,
    tax_amount: row.tax_amount != null ? Number(row.tax_amount) : null,
    category: (row.category as string) ?? null,
    account: (row.account as number) ?? null,
    sub_account: (row.sub_account as number) ?? null,
    extra: (row.extra as Record<string, unknown>) ?? {},
    raw_payload: (row.raw_payload as Record<string, unknown>[]) ?? [],
    normalized_payload:
      (row.normalized_payload as Record<string, unknown>) ?? {},
    normalization_status: (row.normalization_status as string) ?? "pending",
    unresolved_labels: (row.unresolved_labels as string[]) ?? [],
    excluded_labels: (row.excluded_labels as string[]) ?? [],
    matched_mapping_ids: (row.matched_mapping_ids as string[]) ?? [],
  };
}
