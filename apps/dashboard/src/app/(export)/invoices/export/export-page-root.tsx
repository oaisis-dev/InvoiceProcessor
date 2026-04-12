"use client";

/**
 * Client shell for /invoices/export. Routes between the Univer-powered
 * spreadsheet and the plain-table fallback based on:
 *
 *   - ?grid=table              -> force FallbackTablePreview
 *   - preview fetch error      -> FallbackTablePreview (reruns its own fetch)
 *   - default                  -> UniverSpreadsheet (dynamic-imported, ssr: false)
 */

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { FallbackTablePreview } from "./fallback-table-preview";
import { buildWorkbookData } from "./build-workbook-data";
import type { PreviewResponse as TransformPreviewResponse } from "./build-workbook-data";
import { usePreviewAndDownload } from "./use-preview-and-download";
import { GridSkeleton } from "./grid-skeleton";

const UniverSpreadsheet = dynamic(() => import("./univer-spreadsheet"), {
  ssr: false,
  loading: () => <GridSkeleton />,
});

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
    return <FallbackTablePreview initialIds={initialIds} />;
  }

  // -- Success: build the workbook snapshot and hand it to Univer ----------
  const workbookData = buildWorkbookData(
    state.data as unknown as TransformPreviewResponse,
  );

  return (
    <UniverSpreadsheet
      workbookData={workbookData}
      documentTitle={documentTitle}
      onDownload={() => void download()}
      initialIds={initialIds}
    />
  );
}
