"use client";

/**
 * Client component for /invoices/export.
 *
 * Fetches a preview payload from /api/invoices/export-selected (format:
 * "preview"), renders a plain HTML table with column visibility toggling,
 * and offers a "Download .xlsx" action that hits the same route with
 * format: "xlsx" — guaranteeing the file matches the preview.
 *
 * Design goals:
 *   - Never crash. Every failure path renders a sensible empty / error state.
 *   - Preview == file. Both come from prepareExportData() server-side.
 *   - Stay usable with wide column sets via a horizontally scrollable table.
 *   - No editable cells, no spreadsheet libraries. Phase 3 territory.
 */

import { useCallback, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useMountEffect } from "@/hooks/use-mount-effect";
import {
  AlertTriangle,
  ArrowLeft,
  Download,
  Info,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// ---------------------------------------------------------------------------
// Wire types — must stay in sync with the preview branch of the route.
// ---------------------------------------------------------------------------

interface PreviewColumn {
  field_key: string;
  display_name: string;
  section_type: "header" | "summary";
  value_type_code: string;
}

interface PreviewCell {
  display: string;
  align: "right" | null;
}

interface PreviewRow {
  invoice_id: string;
  cells: PreviewCell[];
  missing_extracted_data: boolean;
}

interface PreviewInvoiceMeta {
  id: string;
  status: string | null;
  vendor_name: string | null;
  invoice_number: string | null;
}

type WarningCode =
  | "EMPTY_SELECTION"
  | "TRUNCATED"
  | "MISSING_INVOICES"
  | "INACCESSIBLE_INVOICES"
  | "NO_CANONICAL_FIELDS"
  | "MISSING_EXTRACTED_DATA"
  | "UNAPPROVED_INVOICES";

interface PreviewWarning {
  code: WarningCode;
  message: string;
  details?: Record<string, unknown>;
}

interface PreviewResponse {
  columns: PreviewColumn[];
  rows: PreviewRow[];
  invoices: PreviewInvoiceMeta[];
  warnings: PreviewWarning[];
  column_source: "org" | "system" | "default";
  counts: {
    requested: number;
    resolved: number;
    missing: number;
    inaccessible: number;
  };
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface FallbackTablePreviewProps {
  initialIds: string[];
}

// ---------------------------------------------------------------------------
// Fetch state
// ---------------------------------------------------------------------------

type FetchState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "success"; data: PreviewResponse }
  | { status: "error"; code: "UNAUTHORIZED" | "FORBIDDEN" | "NETWORK" | "SERVER"; message: string };

// Stable empty reference so the useMemo below doesn't see a fresh [] every render.
const EMPTY_COLUMNS: PreviewColumn[] = [];

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function FallbackTablePreview({ initialIds }: FallbackTablePreviewProps) {
  const router = useRouter();
  const [state, setState] = useState<FetchState>({ status: "idle" });
  const [hiddenKeys, setHiddenKeys] = useState<Set<string>>(new Set());
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // The server component only ever renders this client with one `initialIds`
  // value per navigation, so we treat it as a mount-time constant.
  const ids = initialIds;

  const loadPreview = useCallback(async () => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    setState({ status: "loading" });
    setDownloadError(null);

    try {
      const res = await fetch("/api/invoices/export-selected", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, format: "preview" }),
        signal: ac.signal,
      });

      if (res.status === 401) {
        setState({
          status: "error",
          code: "UNAUTHORIZED",
          message: "Your session has expired. Please sign in again.",
        });
        return;
      }
      if (res.status === 403) {
        setState({
          status: "error",
          code: "FORBIDDEN",
          message: "You do not have permission to export invoices.",
        });
        return;
      }
      if (!res.ok) {
        let msg = `Failed to load preview (${res.status}).`;
        try {
          const body = (await res.json()) as { error?: { message?: string } };
          if (body?.error?.message) msg = body.error.message;
        } catch {
          /* ignore parse errors */
        }
        setState({ status: "error", code: "SERVER", message: msg });
        return;
      }

      const data = (await res.json()) as PreviewResponse;
      setState({ status: "success", data });
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      setState({
        status: "error",
        code: "NETWORK",
        message:
          "Could not reach the server. Check your connection and try again.",
      });
    }
  }, [ids]);

  useMountEffect(() => {
    void loadPreview();
    return () => abortRef.current?.abort();
  });

  // -------------------------------------------------------------------------
  // Column visibility
  // -------------------------------------------------------------------------

  // Stabilize `allColumns` so `visibleColumns` doesn't recompute every render.
  const allColumns = useMemo(
    () => (state.status === "success" ? state.data.columns : EMPTY_COLUMNS),
    [state],
  );

  // Resolve visible columns while keeping their ORIGINAL index, so we can
  // index into each row's `cells` array (which is parallel to the full list).
  const visibleColumns = useMemo(() => {
    const out: Array<{ column: PreviewColumn; originalIndex: number }> = [];
    for (let i = 0; i < allColumns.length; i++) {
      const col = allColumns[i]!;
      if (!hiddenKeys.has(col.field_key)) {
        out.push({ column: col, originalIndex: i });
      }
    }
    return out;
  }, [allColumns, hiddenKeys]);

  const toggleColumn = useCallback((fieldKey: string) => {
    setHiddenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(fieldKey)) next.delete(fieldKey);
      else next.add(fieldKey);
      return next;
    });
  }, []);

  const showAllColumns = useCallback(() => setHiddenKeys(new Set()), []);

  // -------------------------------------------------------------------------
  // Download
  // -------------------------------------------------------------------------

  const handleDownload = useCallback(async () => {
    if (downloading) return;
    if (state.status !== "success") return;
    if (state.data.counts.resolved === 0) return;

    setDownloading(true);
    setDownloadError(null);

    try {
      const isDark = document.documentElement.classList.contains("dark");
      const res = await fetch("/api/invoices/export-selected", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids,
          format: "xlsx",
          hiddenColumnKeys: Array.from(hiddenKeys),
          theme: isDark ? "dark" : "light",
        }),
      });

      if (!res.ok) {
        let msg = `Download failed (${res.status}).`;
        try {
          const body = (await res.json()) as { error?: { message?: string } };
          if (body?.error?.message) msg = body.error.message;
        } catch {
          /* ignore */
        }
        setDownloadError(msg);
        return;
      }

      const blob = await res.blob();
      const cd = res.headers.get("Content-Disposition") ?? "";
      const match = cd.match(/filename="?([^"]+)"?/);
      const filename =
        match?.[1] ?? `invoices-${new Date().toISOString().slice(0, 10)}.xlsx`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setDownloadError(
        "Download failed — the network request could not complete.",
      );
    } finally {
      setDownloading(false);
    }
  }, [state, ids, hiddenKeys, downloading]);

  // -------------------------------------------------------------------------
  // Render branches
  // -------------------------------------------------------------------------

  return (
    <div className="flex flex-col gap-4 -mt-2">
      <Header
        onBack={() => router.push("/invoices")}
        onDownload={handleDownload}
        onRefresh={loadPreview}
        canDownload={
          state.status === "success" &&
          state.data.counts.resolved > 0 &&
          !downloading
        }
        downloading={downloading}
        allColumns={allColumns}
        hiddenKeys={hiddenKeys}
        onToggleColumn={toggleColumn}
        onShowAll={showAllColumns}
      />

      {downloadError && (
        <WarningBanner
          tone="error"
          message={downloadError}
          onDismiss={() => setDownloadError(null)}
        />
      )}

      {state.status === "loading" && <LoadingState />}

      {state.status === "error" && (
        <ErrorState
          code={state.code}
          message={state.message}
          onRetry={loadPreview}
          onSignIn={() => router.push("/sign-in")}
        />
      )}

      {state.status === "success" && (
        <SuccessBody data={state.data} visibleColumns={visibleColumns} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

function Header({
  onBack,
  onDownload,
  onRefresh,
  canDownload,
  downloading,
  allColumns,
  hiddenKeys,
  onToggleColumn,
  onShowAll,
}: {
  onBack: () => void;
  onDownload: () => void;
  onRefresh: () => void;
  canDownload: boolean;
  downloading: boolean;
  allColumns: PreviewColumn[];
  hiddenKeys: Set<string>;
  onToggleColumn: (key: string) => void;
  onShowAll: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={onBack}
          className="flex size-8 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          title="Back to invoices"
        >
          <ArrowLeft className="size-4" />
        </button>
        <h1 className="text-2xl font-bold tracking-tight text-foreground truncate">
          Export preview
        </h1>
      </div>

      <div className="flex items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 rounded-lg h-9"
              disabled={allColumns.length === 0}
            >
              <SlidersHorizontal className="size-4" />
              Columns
              {hiddenKeys.size > 0 && (
                <span className="text-xs text-muted-foreground">
                  ({allColumns.length - hiddenKeys.size}/{allColumns.length})
                </span>
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="w-64 max-h-[60vh] overflow-y-auto"
          >
            <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Toggle columns
            </div>
            <DropdownMenuSeparator />
            {allColumns.length === 0 ? (
              <div className="px-2 py-1.5 text-xs text-muted-foreground">
                No columns available.
              </div>
            ) : (
              <>
                {allColumns.map((col) => {
                  const isVisible = !hiddenKeys.has(col.field_key);
                  return (
                    <DropdownMenuItem
                      key={col.field_key}
                      onClick={(e) => {
                        e.preventDefault();
                        onToggleColumn(col.field_key);
                      }}
                      className="flex items-center justify-between cursor-pointer"
                    >
                      <span className="text-sm">{col.display_name}</span>
                      {isVisible && (
                        <span className="size-2 rounded-full bg-foreground" />
                      )}
                    </DropdownMenuItem>
                  );
                })}
                {hiddenKeys.size > 0 && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={onShowAll}
                      className="text-sm text-muted-foreground cursor-pointer"
                    >
                      Show all columns
                    </DropdownMenuItem>
                  </>
                )}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 rounded-lg h-9"
          onClick={onRefresh}
          title="Reload preview"
        >
          <RefreshCw className="size-4" />
        </Button>

        <Button
          size="sm"
          className="gap-1.5 rounded-lg h-9 bg-primary text-primary-foreground hover:bg-primary/90"
          onClick={onDownload}
          disabled={!canDownload}
        >
          {downloading ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Download className="size-4" />
          )}
          Download .xlsx
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Success body (summary + warnings + table)
// ---------------------------------------------------------------------------

interface VisibleColumn {
  column: PreviewColumn;
  originalIndex: number;
}

function SuccessBody({
  data,
  visibleColumns,
}: {
  data: PreviewResponse;
  visibleColumns: VisibleColumn[];
}) {
  const { counts, warnings, rows } = data;
  const hasNoResults = counts.resolved === 0;

  return (
    <div className="flex flex-col gap-4 px-4 sm:px-6 lg:px-8">
      {/* Summary line */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm text-muted-foreground">
        <span>
          <span className="font-medium text-foreground">{counts.resolved}</span>{" "}
          of <span className="font-medium text-foreground">{counts.requested}</span>{" "}
          selected invoices will be exported
        </span>
        <span>
          <span className="font-medium text-foreground">
            {visibleColumns.length}
          </span>{" "}
          of{" "}
          <span className="font-medium text-foreground">
            {data.columns.length}
          </span>{" "}
          columns visible
        </span>
      </div>

      {/* Warnings stack */}
      {warnings.length > 0 && (
        <div className="flex flex-col gap-2">
          {warnings.map((w, idx) => (
            <WarningBanner
              key={`${w.code}-${idx}`}
              tone={warningTone(w.code)}
              message={w.message}
            />
          ))}
        </div>
      )}

      {/* Table or empty state */}
      {hasNoResults ? (
        <EmptyState />
      ) : (
        <PreviewTable visibleColumns={visibleColumns} rows={rows} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Preview table
// ---------------------------------------------------------------------------

function PreviewTable({
  visibleColumns,
  rows,
}: {
  visibleColumns: VisibleColumn[];
  rows: PreviewRow[];
}) {
  if (visibleColumns.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-background p-10 text-center text-sm text-muted-foreground">
        All columns are hidden. Use the Columns menu to show at least one.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-background overflow-hidden">
      {/*
        Horizontal scroll container. `overflow-x-auto` + `min-w-max` on the
        table lets a wide column set scroll sideways without breaking the
        sticky row-number column.
      */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-max text-sm border-collapse">
          <thead>
            <tr className="bg-muted/40 border-b border-border">
              <th className="sticky left-0 z-10 bg-muted/40 px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider border-r border-border/50 w-10">
                #
              </th>
              {visibleColumns.map(({ column }) => (
                <th
                  key={column.field_key}
                  className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider border-r border-border/50 whitespace-nowrap"
                  title={`${column.section_type} · ${column.value_type_code}`}
                >
                  {column.display_name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIdx) => (
              <PreviewTableRow
                key={row.invoice_id}
                row={row}
                rowIdx={rowIdx}
                visibleColumns={visibleColumns}
              />
            ))}
          </tbody>
        </table>
      </div>
      <div className="border-t border-border/50 px-3 py-2 text-xs text-muted-foreground">
        {rows.length} row{rows.length === 1 ? "" : "s"}
      </div>
    </div>
  );
}

function PreviewTableRow({
  row,
  rowIdx,
  visibleColumns,
}: {
  row: PreviewRow;
  rowIdx: number;
  visibleColumns: VisibleColumn[];
}) {
  return (
    <tr
      className={`border-b border-border/50 hover:bg-muted/30 ${
        row.missing_extracted_data ? "bg-amber-50/40 dark:bg-amber-950/10" : ""
      }`}
      title={
        row.missing_extracted_data
          ? "This invoice has no extracted data yet."
          : undefined
      }
    >
      <td className="sticky left-0 z-10 bg-background px-3 py-2 text-xs text-muted-foreground border-r border-border/50 whitespace-nowrap">
        {rowIdx + 1}
      </td>
      {visibleColumns.map(({ column, originalIndex }) => {
        // Rows from the server are parallel to the FULL column list, so we
        // look up by the preserved original index, not the visible position.
        const cell = row.cells[originalIndex];
        const isBlank = !cell || cell.display === "";
        return (
          <td
            key={column.field_key}
            className={`px-3 py-2 border-r border-border/50 whitespace-nowrap max-w-[320px] truncate ${
              cell?.align === "right" ? "text-right tabular-nums" : ""
            } ${isBlank ? "text-muted-foreground/50" : "text-foreground"}`}
            title={cell?.display || undefined}
          >
            {isBlank ? "\u2014" : cell!.display}
          </td>
        );
      })}
    </tr>
  );
}

// ---------------------------------------------------------------------------
// Warning banner
// ---------------------------------------------------------------------------

type BannerTone = "info" | "warn" | "error";

function warningTone(code: WarningCode): BannerTone {
  switch (code) {
    case "EMPTY_SELECTION":
      return "warn";
    case "TRUNCATED":
    case "MISSING_INVOICES":
    case "INACCESSIBLE_INVOICES":
    case "UNAPPROVED_INVOICES":
    case "MISSING_EXTRACTED_DATA":
      return "warn";
    case "NO_CANONICAL_FIELDS":
      return "info";
    default:
      return "info";
  }
}

function WarningBanner({
  tone,
  message,
  onDismiss,
}: {
  tone: BannerTone;
  message: string;
  onDismiss?: () => void;
}) {
  const styles =
    tone === "error"
      ? "border-destructive/40 bg-destructive/5 text-destructive"
      : tone === "warn"
        ? "border-amber-500/40 bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
        : "border-border bg-muted/40 text-foreground/80";
  const Icon = tone === "info" ? Info : AlertTriangle;
  return (
    <div
      className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-sm ${styles}`}
    >
      <Icon className="size-4 mt-0.5 shrink-0" />
      <div className="flex-1">{message}</div>
      {onDismiss && (
        <button
          onClick={onDismiss}
          className="text-xs underline opacity-70 hover:opacity-100"
        >
          Dismiss
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Other states
// ---------------------------------------------------------------------------

function LoadingState() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-20 text-sm text-muted-foreground">
      <Loader2 className="size-6 animate-spin" />
      Loading export preview…
    </div>
  );
}

function EmptyState() {
  return (
    <div className="rounded-xl border border-dashed border-border bg-background p-10 text-center">
      <p className="text-sm font-medium text-foreground">
        Nothing to preview.
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        Go back to Invoices and select one or more rows, then click
        &ldquo;Download&rdquo; to start a new export.
      </p>
    </div>
  );
}

function ErrorState({
  code,
  message,
  onRetry,
  onSignIn,
}: {
  code: "UNAUTHORIZED" | "FORBIDDEN" | "NETWORK" | "SERVER";
  message: string;
  onRetry: () => void;
  onSignIn: () => void;
}) {
  return (
    <div className="mx-4 sm:mx-6 lg:mx-8 rounded-xl border border-destructive/30 bg-destructive/5 p-6">
      <div className="flex items-start gap-3">
        <AlertTriangle className="size-5 text-destructive mt-0.5 shrink-0" />
        <div className="flex-1">
          <p className="text-sm font-medium text-foreground">{message}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {code === "UNAUTHORIZED" ? (
              <Button size="sm" onClick={onSignIn}>
                Sign in
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={onRetry}>
                <RefreshCw className="size-3.5 mr-1.5" />
                Retry
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
