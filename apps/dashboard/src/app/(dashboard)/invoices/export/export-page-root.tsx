"use client";

/**
 * Client shell for /invoices/export. Routes between the Univer-powered
 * Lido preview and the plain-table fallback based on:
 *
 *   - ?grid=table              → force FallbackTablePreview
 *   - preview fetch error      → FallbackTablePreview (reruns its own fetch)
 *   - default                  → UniverGrid (dynamic-imported, ssr: false)
 *
 * Uses the shared usePreviewAndDownload hook so the Univer branch uses
 * the same request shape + download flow as the fallback; the fallback
 * keeps its own in-component state machine because it also needs to
 * operate standalone when ?grid=table is set.
 */

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { FallbackTablePreview } from "./fallback-table-preview";
import { UniverGrid, GridSkeleton } from "./univer-grid";
import { buildWorkbookData } from "./univer-grid/build-workbook-data";
import type { PreviewResponse as TransformPreviewResponse } from "./univer-grid/build-workbook-data";
import { usePreviewAndDownload } from "./use-preview-and-download";

interface ExportPageRootProps {
  initialIds: string[];
}

export function ExportPageRoot({ initialIds }: ExportPageRootProps) {
  const searchParams = useSearchParams();
  const forceTable = searchParams?.get("grid") === "table";

  const { state, download } = usePreviewAndDownload(initialIds);

  const documentTitle = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const n = initialIds.length;
    return `Export — ${n} invoice${n === 1 ? "" : "s"} — ${today}`;
  }, [initialIds]);

  // -- Forced fallback path -------------------------------------------------
  if (forceTable) {
    return <FallbackTablePreview initialIds={initialIds} />;
  }

  // -- Loading / error paths ------------------------------------------------
  if (state.status === "idle" || state.status === "loading") {
    return <GridSkeleton />;
  }
  if (state.status === "error") {
    // The fallback will re-fetch and show its own error / retry UI.
    return <FallbackTablePreview initialIds={initialIds} />;
  }

  // -- Success: build the workbook snapshot and hand it to Univer ----------
  // The transform + hook wire types are structurally identical but declared
  // in separate modules (so build-workbook-data stays dep-free). Cast through
  // unknown to bridge the two.
  const workbookData = buildWorkbookData(
    state.data as unknown as TransformPreviewResponse,
  );

  return (
    <UniverGrid
      workbookData={workbookData}
      documentTitle={documentTitle}
      onDownload={() => void download()}
      initialIds={initialIds}
    />
  );
}
