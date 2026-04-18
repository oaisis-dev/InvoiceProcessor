/**
 * Shared invoice-loading + warning-collection pipeline for the
 * "Export selected invoices" flow.
 *
 * The preview endpoint and the xlsx download endpoint both call
 * prepareExportData() so the rows they show / emit are driven by the same
 * query, location scoping, and column schema. Any divergence between
 * preview and file must be fixed here — not duplicated at the callers.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthContext } from "@/lib/auth/authz";
import {
  loadExportColumns,
  type ColumnSource,
  type ExportColumn,
} from "./load-columns";
import {
  buildExportRows,
  type ExportLineItem,
  type ExportRow,
  type SelectedExportInvoice,
} from "./build-rows";

/**
 * Explicit column list for the invoices query.
 *
 * Includes: scoping (id, status, location_id), JSONB source of truth
 * (normalized_document), and every scalar column promoted by Projector
 * (packages/shared/src/normalization/projector.ts). Must stay aligned with
 * SelectedExportInvoice in build-rows.ts.
 *
 * We don't `select("*")` because the invoices row has fields we don't want
 * to ship to the client (raw_text, confidence_scores, error_message, etc.).
 */
const INVOICE_SELECT_COLUMNS =
  "id, status, location_id, normalized_document, raw_extraction, " +
  "vendor_name, invoice_number, invoice_date, currency, " +
  "total_amount, subtotal_amount, tax_amount_total, " +
  "freight_amount, shipping_amount, discount_amount";

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

/** Maximum ids accepted per request — keeps response size + DB fan-out bounded. */
export const MAX_SELECTED = 500;

/** Batch size for the line-item IN-query — matches export-by-category/route.ts. */
const LINE_ITEM_BATCH_SIZE = 300;

/** Per-invoice cap on how many line items we include in the export. */
export const MAX_LINE_ITEMS_PER_INVOICE = 1000;

/** Explicit select list for invoice_line_items. */
const LINE_ITEM_SELECT_COLUMNS =
  "invoice_id, sort_order, item_code, description, quantity, size, " +
  "unit, unit_price, extended_price, tax_amount, category, account, sub_account";

// ---------------------------------------------------------------------------
// Warnings
// ---------------------------------------------------------------------------

export type ExportWarningCode =
  | "EMPTY_SELECTION"
  | "TRUNCATED"
  | "MISSING_INVOICES"
  | "INACCESSIBLE_INVOICES"
  | "NO_CANONICAL_FIELDS"
  | "MISSING_EXTRACTED_DATA"
  | "UNAPPROVED_INVOICES"
  | "LINE_ITEMS_TRUNCATED";

export interface ExportWarning {
  code: ExportWarningCode;
  message: string;
  details?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Result
// ---------------------------------------------------------------------------

export interface ExportPayload {
  /** Invoices actually resolved (after dedupe, scoping, truncation). */
  invoices: SelectedExportInvoice[];
  /** Column schema used for both preview and xlsx. */
  columns: ExportColumn[];
  /** Where the column schema came from. */
  columnSource: ColumnSource;
  /** Pre-formatted rows, parallel to `columns`. */
  rows: ExportRow[];
  /**
   * Line items for the "Line Items" second worksheet, grouped by invoice_id
   * and already capped at MAX_LINE_ITEMS_PER_INVOICE rows per invoice. Empty
   * array when `includeLineItems: false` or when no invoices have line items.
   */
  lineItems: ExportLineItem[];
  /** Non-fatal issues the preview should surface; never throws. */
  warnings: ExportWarning[];
  /** Ids the caller asked for but we couldn't find (stale / RLS-hidden). */
  missingIds: string[];
  /** Ids that were found but filtered out by location scoping. */
  inaccessibleIds: string[];
  /** Normalized, de-duped, truncated id list actually queried. */
  requestedIds: string[];
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

export interface PrepareExportInput {
  /** Raw ids as received from the client — anything goes, we'll sanitize. */
  ids: unknown;
  /** Optional client-side column visibility filter. Unknown keys are ignored. */
  hiddenColumnKeys?: unknown;
  /**
   * Whether to fetch + include line items for the second worksheet.
   * Defaults to true. Non-boolean values are coerced to the default.
   */
  includeLineItems?: unknown;
}

function sanitizeIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw.filter(
        (id): id is string => typeof id === "string" && id.trim().length > 0,
      ),
    ),
  );
}

/**
 * Supabase returns PostgreSQL `NUMERIC(12,2)` values as JS numbers in the
 * HTTP REST path, but some environments / older drivers return them as
 * strings. Normalize defensively so downstream formatters see a real number
 * or null, never `"12.34"`.
 */
function toNumber(raw: unknown): number | null {
  if (raw == null) return null;
  if (typeof raw === "number") return isNaN(raw) ? null : raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "") return null;
    const n = Number(trimmed);
    return isNaN(n) ? null : n;
  }
  return null;
}

function sanitizeHiddenKeys(raw: unknown): Set<string> {
  if (!Array.isArray(raw)) return new Set();
  return new Set(
    raw.filter(
      (k): k is string => typeof k === "string" && k.trim().length > 0,
    ),
  );
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

/**
 * Load everything needed to preview or download the selected invoices.
 *
 * This function NEVER throws on user-facing error conditions — it collects
 * them into `warnings` so the preview page can render a partial result with
 * a banner rather than a 500. Hard DB errors still reject the promise.
 */
export async function prepareExportData(
  supabase: SupabaseClient,
  context: AuthContext,
  input: PrepareExportInput,
): Promise<ExportPayload> {
  const warnings: ExportWarning[] = [];

  // ---------- Sanitize ids ----------
  const allIds = sanitizeIds(input.ids);
  const hiddenKeys = sanitizeHiddenKeys(input.hiddenColumnKeys);
  // Default-true: only an explicit `false` disables the second sheet.
  const includeLineItems = input.includeLineItems !== false;

  if (allIds.length === 0) {
    // Still load columns so the preview can show the header row.
    const { columns, source } = await loadExportColumns(
      supabase,
      context.orgId,
    );
    if (source !== "org") {
      warnings.push({
        code: "NO_CANONICAL_FIELDS",
        message:
          source === "system"
            ? "This org has no custom field schema — using the system template."
            : "No field schema found — using a default fallback column set.",
        details: { source },
      });
    }
    warnings.push({
      code: "EMPTY_SELECTION",
      message: "No invoices were selected.",
    });
    return {
      invoices: [],
      columns: applyHiddenFilter(columns, hiddenKeys),
      columnSource: source,
      rows: [],
      lineItems: [],
      warnings,
      missingIds: [],
      inaccessibleIds: [],
      requestedIds: [],
    };
  }

  // ---------- Truncate ----------
  let requestedIds = allIds;
  if (requestedIds.length > MAX_SELECTED) {
    warnings.push({
      code: "TRUNCATED",
      message: `Only the first ${MAX_SELECTED} of ${requestedIds.length} selected invoices will be exported.`,
      details: {
        limit: MAX_SELECTED,
        requested_count: requestedIds.length,
      },
    });
    requestedIds = requestedIds.slice(0, MAX_SELECTED);
  }

  // ---------- Fetch invoices (RLS scoped) ----------
  const { data: rows, error: fetchError } = await supabase
    .from("invoices")
    .select(INVOICE_SELECT_COLUMNS)
    .in("id", requestedIds);

  if (fetchError) {
    // Propagate DB errors — callers convert to 500.
    throw new Error(`Failed to fetch invoices: ${fetchError.message}`);
  }

  // Supabase's generic types widen to `GenericStringError[]` when the select
  // string isn't a static literal; we know the shape is safe, so convert via
  // `unknown` to satisfy the typechecker without broadening the rest.
  const fetchedRows = ((rows ?? []) as unknown) as Array<Record<string, unknown>>;
  const foundIds = new Set(fetchedRows.map((r) => r.id as string));
  const missingIds = requestedIds.filter((id) => !foundIds.has(id));
  if (missingIds.length > 0) {
    warnings.push({
      code: "MISSING_INVOICES",
      message: `${missingIds.length} invoice${missingIds.length === 1 ? " was" : "s were"} not found. They may have been deleted or you no longer have access.`,
      details: { count: missingIds.length },
    });
  }

  // ---------- Location scoping ----------
  const inaccessibleIds: string[] = [];
  const accessibleRows = fetchedRows.filter((row) => {
    const loc = (row.location_id as string | null) ?? null;
    const ok =
      context.role === "admin" ||
      context.locationId == null ||
      loc == null ||
      loc === context.locationId;
    if (!ok) inaccessibleIds.push(row.id as string);
    return ok;
  });

  if (inaccessibleIds.length > 0) {
    warnings.push({
      code: "INACCESSIBLE_INVOICES",
      message: `${inaccessibleIds.length} invoice${inaccessibleIds.length === 1 ? " is" : "s are"} outside your location scope and were skipped.`,
      details: { count: inaccessibleIds.length },
    });
  }

  // ---------- Preserve caller order ----------
  const orderIndex = new Map(requestedIds.map((id, idx) => [id, idx] as const));
  accessibleRows.sort(
    (a, b) =>
      (orderIndex.get(a.id as string) ?? 0) -
      (orderIndex.get(b.id as string) ?? 0),
  );

  const invoices: SelectedExportInvoice[] = accessibleRows.map((row) => ({
    id: row.id as string,
    status: (row.status as string | null) ?? null,
    normalized_document:
      (row.normalized_document as Record<string, unknown> | null) ?? null,
    raw_extraction:
      (row.raw_extraction as Record<string, unknown> | null) ?? null,
    vendor_name: (row.vendor_name as string | null) ?? null,
    invoice_number: (row.invoice_number as string | null) ?? null,
    invoice_date: (row.invoice_date as string | null) ?? null,
    currency: (row.currency as string | null) ?? null,
    total_amount: toNumber(row.total_amount),
    subtotal_amount: toNumber(row.subtotal_amount),
    tax_amount_total: toNumber(row.tax_amount_total),
    freight_amount: toNumber(row.freight_amount),
    shipping_amount: toNumber(row.shipping_amount),
    discount_amount: toNumber(row.discount_amount),
  }));

  // ---------- Status warning ----------
  const unapprovedCount = invoices.filter(
    (inv) => inv.status !== "approved" && inv.status !== "exported",
  ).length;
  if (unapprovedCount > 0) {
    warnings.push({
      code: "UNAPPROVED_INVOICES",
      message: `${unapprovedCount} invoice${unapprovedCount === 1 ? " is" : "s are"} not yet approved. The file will download, but their status will not change.`,
      details: { count: unapprovedCount },
    });
  }

  // ---------- Columns ----------
  const { columns: allColumns, source: columnSource } = await loadExportColumns(
    supabase,
    context.orgId,
  );
  if (columnSource !== "org") {
    warnings.push({
      code: "NO_CANONICAL_FIELDS",
      message:
        columnSource === "system"
          ? "This org has no custom field schema — using the system template."
          : "No field schema found — using a default fallback column set.",
      details: { source: columnSource },
    });
  }
  const columns = applyHiddenFilter(allColumns, hiddenKeys);

  // ---------- Line items ----------
  const lineItems: ExportLineItem[] = [];
  if (includeLineItems && invoices.length > 0) {
    const truncatedInvoiceIds: string[] = [];
    const accessibleIds = invoices.map((inv) => inv.id);

    for (let i = 0; i < accessibleIds.length; i += LINE_ITEM_BATCH_SIZE) {
      const batch = accessibleIds.slice(i, i + LINE_ITEM_BATCH_SIZE);
      const { data: itemRows, error: itemsError } = await supabase
        .from("invoice_line_items")
        .select(LINE_ITEM_SELECT_COLUMNS)
        .in("invoice_id", batch)
        .order("invoice_id", { ascending: true })
        .order("sort_order", { ascending: true });

      if (itemsError) {
        throw new Error(`Failed to fetch line items: ${itemsError.message}`);
      }

      const batchRows = ((itemRows ?? []) as unknown) as Array<Record<string, unknown>>;
      // Track per-invoice counts so we can enforce the per-invoice cap.
      const perInvoiceCount = new Map<string, number>();
      for (const r of batchRows) {
        const invoiceId = r.invoice_id as string;
        const seen = perInvoiceCount.get(invoiceId) ?? 0;
        if (seen >= MAX_LINE_ITEMS_PER_INVOICE) {
          if (!truncatedInvoiceIds.includes(invoiceId)) {
            truncatedInvoiceIds.push(invoiceId);
          }
          continue;
        }
        perInvoiceCount.set(invoiceId, seen + 1);
        lineItems.push({
          invoice_id: invoiceId,
          sort_order: toNumber(r.sort_order),
          item_code: (r.item_code as string | null) ?? null,
          description: (r.description as string | null) ?? null,
          quantity: toNumber(r.quantity),
          size: (r.size as string | null) ?? null,
          unit: (r.unit as string | null) ?? null,
          unit_price: toNumber(r.unit_price),
          extended_price: toNumber(r.extended_price),
          tax_amount: toNumber(r.tax_amount),
          category: (r.category as string | null) ?? null,
          account: toNumber(r.account),
          sub_account: toNumber(r.sub_account),
        });
      }
    }

    if (truncatedInvoiceIds.length > 0) {
      warnings.push({
        code: "LINE_ITEMS_TRUNCATED",
        message: `${truncatedInvoiceIds.length} invoice${truncatedInvoiceIds.length === 1 ? " has" : "s have"} more than ${MAX_LINE_ITEMS_PER_INVOICE} line items; extra rows were dropped from the Line Items sheet.`,
        details: {
          limit: MAX_LINE_ITEMS_PER_INVOICE,
          truncated_invoice_ids: truncatedInvoiceIds,
        },
      });
    }
  }

  // ---------- Rows (with line items merged as columns) ----------
  const rowsBuilt = buildExportRows(invoices, columns, lineItems);

  // ---------- Missing-extraction warning ----------
  const missingExtractedCount = rowsBuilt.filter(
    (r) => r.missingExtractedData,
  ).length;
  if (missingExtractedCount > 0) {
    warnings.push({
      code: "MISSING_EXTRACTED_DATA",
      message: `${missingExtractedCount} invoice${missingExtractedCount === 1 ? " has" : "s have"} no extracted data yet. Those rows will be mostly blank.`,
      details: { count: missingExtractedCount },
    });
  }

  return {
    invoices,
    columns,
    columnSource,
    rows: rowsBuilt,
    lineItems,
    warnings,
    missingIds,
    inaccessibleIds,
    requestedIds,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function applyHiddenFilter(
  columns: ExportColumn[],
  hiddenKeys: Set<string>,
): ExportColumn[] {
  if (hiddenKeys.size === 0) return columns;
  const filtered = columns.filter((c) => !hiddenKeys.has(c.field_key));
  // Never return zero columns — if the user hid everything, fall back to all.
  return filtered.length > 0 ? filtered : columns;
}
