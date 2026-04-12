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
import { useSearchParams, useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { ArrowLeft, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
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
  const router = useRouter();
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
    return (
      <div className="flex flex-1 min-h-0 flex-col">
        <ExportContextBar
          title={documentTitle}
          onBack={() => router.push("/invoices")}
          onDownload={() => void download()}
        />
        <GridSkeleton />
      </div>
    );
  }
  if (state.status === "error") {
    return <FallbackTablePreview initialIds={initialIds} />;
  }

  // -- Success: build the workbook snapshot and hand it to Univer ----------
  const workbookData = buildWorkbookData(
    state.data as unknown as TransformPreviewResponse,
  );

  return (
    <div className="flex flex-1 min-h-0 flex-col -m-4 sm:-m-6 lg:-m-8">
      <ExportContextBar
        title={documentTitle}
        onBack={() => router.push("/invoices")}
        onDownload={() => void download()}
      />
      <UniverSpreadsheet
        workbookData={workbookData}
        documentTitle={documentTitle}
        onDownload={() => void download()}
        initialIds={initialIds}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Context bar above Univer
// ---------------------------------------------------------------------------

function ExportContextBar({
  title,
  onBack,
  onDownload,
}: {
  title: string;
  onBack: () => void;
  onDownload: () => void;
}) {
  return (
    <div className="flex h-11 shrink-0 items-center justify-between border-b border-border bg-background px-3 gap-3">
      <div className="flex items-center gap-2 min-w-0">
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          onClick={onBack}
          title="Back to invoices"
        >
          <ArrowLeft className="size-4" />
        </Button>
        <span className="text-sm font-bold truncate">{title}</span>
      </div>
      <Button
        size="sm"
        className="h-7 gap-1.5 shrink-0 text-white"
        style={{ background: "#0B6E4F" }}
        onClick={onDownload}
      >
        <Download className="size-3.5" />
        Download .xlsx
      </Button>
    </div>
  );
}
