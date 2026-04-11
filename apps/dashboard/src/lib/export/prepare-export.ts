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
  type ExportRow,
  type SelectedExportInvoice,
} from "./build-rows";

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

/** Maximum ids accepted per request — keeps response size + DB fan-out bounded. */
export const MAX_SELECTED = 500;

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
  | "UNAPPROVED_INVOICES";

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
    .select(
      "id, status, location_id, vendor_name, invoice_number, invoice_date, total_amount, normalized_document",
    )
    .in("id", requestedIds);

  if (fetchError) {
    // Propagate DB errors — callers convert to 500.
    throw new Error(`Failed to fetch invoices: ${fetchError.message}`);
  }

  const fetchedRows = (rows ?? []) as Array<Record<string, unknown>>;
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
    vendor_name: (row.vendor_name as string | null) ?? null,
    invoice_number: (row.invoice_number as string | null) ?? null,
    invoice_date: (row.invoice_date as string | null) ?? null,
    total_amount: (row.total_amount as number | null) ?? null,
    normalized_document:
      (row.normalized_document as Record<string, unknown> | null) ?? null,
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

  // ---------- Rows ----------
  const rowsBuilt = buildExportRows(invoices, columns);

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
