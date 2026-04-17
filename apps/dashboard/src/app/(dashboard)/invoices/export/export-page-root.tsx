"use client";

/**
 * Client shell for /invoices/export. Routes between the custom spreadsheet
 * UI and the plain-table fallback based on:
 *
 *   - ?grid=table              -> force FallbackTablePreview
 *   - preview fetch error      -> FallbackTablePreview (reruns its own fetch)
 *   - prefetchedData           -> render immediately (no client fetch)
 *   - default                  -> SpreadsheetShell (custom React grid)
 */

import { useMemo } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { FallbackTablePreview } from "./fallback-table-preview";
import { usePreviewAndDownload, type PreviewResponse } from "./use-preview-and-download";
import { GridSkeleton } from "./grid-skeleton";
import { SpreadsheetShell } from "./spreadsheet";

interface ExportPageRootProps {
  initialIds: string[];
  prefetchedData?: PreviewResponse | null;
}

export function ExportPageRoot({ initialIds, prefetchedData }: ExportPageRootProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const forceTable = searchParams?.get("grid") === "table";

  // Only fetch client-side if no prefetched data
  const { state, download } = usePreviewAndDownload(
    initialIds,
    prefetchedData ?? undefined,
  );

  const documentTitle = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const n = initialIds.length;
    return `Export — ${n} invoice${n === 1 ? "" : "s"} — ${today}`;
  }, [initialIds]);

  // -- Forced fallback path -------------------------------------------------
  if (forceTable) {
    return <div className="-m-4 sm:-m-6 lg:-m-8"><FallbackTablePreview initialIds={initialIds} /></div>;
  }

  // -- Loading / error paths ------------------------------------------------
  if (state.status === "idle" || state.status === "loading") {
    return (
      <div className="rounded-xl border border-border overflow-hidden shadow-sm" style={{ height: "calc(100vh - 120px)" }}>
        <GridSkeleton />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div className="rounded-xl border border-border overflow-hidden shadow-sm">
        <FallbackTablePreview initialIds={initialIds} />
      </div>
    );
  }

  // -- Success: render custom spreadsheet grid ------------------------------
  return (
    <div className="rounded-xl border border-border overflow-hidden shadow-sm" style={{ height: "calc(100vh - 120px)" }}>
      <SpreadsheetShell
        title={documentTitle}
        columns={state.data.columns}
        rows={state.data.rows}
        lineItems={state.data.line_items}
        invoices={state.data.invoices}
        onDownload={() => void download()}
        onBack={() => router.push("/invoices")}
      />
    </div>
  );
}
