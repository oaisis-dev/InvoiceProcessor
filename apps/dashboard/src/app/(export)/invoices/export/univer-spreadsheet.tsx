"use client";

/**
 * Clean Univer spreadsheet for the export preview. No custom chrome --
 * Univer owns the entire UI (menu bar, toolbar, formula bar, sheet tabs).
 *
 * Initialization mirrors the known-working implementation at
 * components/spreadsheet/univer/univer-grid.tsx exactly.
 *
 * The only custom UI is a floating "Download .xlsx" button and a
 * "Preview only" hint.
 */

import { Component, useRef, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, Download } from "lucide-react";
import type { IWorkbookData } from "@univerjs/presets";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { FallbackTablePreview } from "./fallback-table-preview";
import "./univer-overrides.css";

interface UniverSpreadsheetProps {
  workbookData: IWorkbookData;
  documentTitle: string;
  onDownload: () => void;
  initialIds: string[];
}

export default function UniverSpreadsheet(props: UniverSpreadsheetProps) {
  return (
    <UniverErrorBoundary fallbackIds={props.initialIds}>
      <UniverSpreadsheetInner {...props} />
    </UniverErrorBoundary>
  );
}

function UniverSpreadsheetInner({
  workbookData,
  onDownload,
}: UniverSpreadsheetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const univerAPIRef = useRef<any>(null);

  useMountEffect(() => {
    if (!containerRef.current || univerAPIRef.current) return;
    let mounted = true;

    (async () => {
      // Dynamic imports -- identical to the working implementation
      const { createUniver, LocaleType, mergeLocales } = await import(
        "@univerjs/presets"
      );
      const { UniverSheetsCorePreset } = await import(
        "@univerjs/preset-sheets-core"
      );
      const { UniverSheetsFindReplacePreset } = await import(
        "@univerjs/preset-sheets-find-replace"
      );
      const { UniverSheetsSortPreset } = await import(
        "@univerjs/preset-sheets-sort"
      );
      const { UniverSheetsFilterPreset } = await import(
        "@univerjs/preset-sheets-filter"
      );
      const { UniverSheetsConditionalFormattingPreset } = await import(
        "@univerjs/preset-sheets-conditional-formatting"
      );
      const { UniverSheetsDataValidationPreset } = await import(
        "@univerjs/preset-sheets-data-validation"
      );

      const sheetsEnUS = (
        await import("@univerjs/preset-sheets-core/locales/en-US")
      ).default;
      const findReplaceEnUS = (
        await import("@univerjs/preset-sheets-find-replace/locales/en-US")
      ).default;
      const sortEnUS = (
        await import("@univerjs/preset-sheets-sort/locales/en-US")
      ).default;
      const filterEnUS = (
        await import("@univerjs/preset-sheets-filter/locales/en-US")
      ).default;
      const cfEnUS = (
        await import(
          "@univerjs/preset-sheets-conditional-formatting/locales/en-US"
        )
      ).default;
      const dvEnUS = (
        await import(
          "@univerjs/preset-sheets-data-validation/locales/en-US"
        )
      ).default;

      await import(
        "@univerjs/preset-sheets-core/lib/index.css" as string
      );
      await import(
        "@univerjs/preset-sheets-find-replace/lib/index.css" as string
      );
      await import(
        "@univerjs/preset-sheets-filter/lib/index.css" as string
      );
      await import(
        "@univerjs/preset-sheets-conditional-formatting/lib/index.css" as string
      );
      await import(
        "@univerjs/preset-sheets-data-validation/lib/index.css" as string
      );

      if (!mounted || !containerRef.current) return;

      const { univerAPI } = createUniver({
        locale: LocaleType.EN_US,
        locales: {
          [LocaleType.EN_US]: mergeLocales(
            sheetsEnUS,
            findReplaceEnUS,
            sortEnUS,
            filterEnUS,
            cfEnUS,
            dvEnUS,
          ),
        },
        presets: [
          UniverSheetsCorePreset({
            container: containerRef.current,
            header: true,
            toolbar: true,
            formulaBar: true,
            footer: { sheetBar: true, statisticBar: true },
            contextMenu: true,
          }),
          UniverSheetsFindReplacePreset(),
          UniverSheetsSortPreset(),
          UniverSheetsFilterPreset(),
          UniverSheetsConditionalFormattingPreset(),
          UniverSheetsDataValidationPreset(),
        ],
      });

      if (!mounted) {
        univerAPI.dispose();
        return;
      }

      univerAPIRef.current = univerAPI;
      univerAPI.createWorkbook(
        workbookData as unknown as Parameters<typeof univerAPI.createWorkbook>[0],
      );
    })().catch((err) => {
      console.error("[export] Univer mount failed:", err);
    });

    return () => {
      mounted = false;
      if (univerAPIRef.current) {
        try {
          univerAPIRef.current.dispose();
        } catch {
          // Ignore cleanup errors
        }
        univerAPIRef.current = null;
      }
    };
  });

  return (
    <div className="export-univer-wrapper">
      {/* Univer mounts its full UI into this container */}
      <div
        ref={containerRef}
        className="export-univer-container"
      />

      {/* Floating download button */}
      <button
        type="button"
        className="export-univer-download-btn"
        onClick={onDownload}
      >
        <Download size={15} />
        Download .xlsx
      </button>

      {/* Preview hint */}
      <span className="export-univer-preview-hint">
        Preview only — download reflects current invoice data
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Error boundary
// ---------------------------------------------------------------------------

interface BoundaryProps {
  children: ReactNode;
  fallbackIds: string[];
}

interface BoundaryState {
  hasError: boolean;
  message: string;
}

class UniverErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { hasError: false, message: "" };

  static getDerivedStateFromError(err: unknown): BoundaryState {
    return {
      hasError: true,
      message:
        err instanceof Error
          ? err.message
          : "The spreadsheet view failed to load.",
    };
  }

  componentDidCatch(err: unknown, info: ErrorInfo): void {
    console.error("[export] Univer grid error:", err, info);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col gap-3 p-4">
          <div className="rounded-lg border border-amber-500/40 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200 flex items-start gap-3">
            <AlertTriangle className="size-4 mt-0.5 shrink-0" />
            <div>
              The spreadsheet view failed to load; showing a simplified table
              instead. Download still works.
              <div className="mt-1 text-xs opacity-75">
                {this.state.message}
              </div>
            </div>
          </div>
          <FallbackTablePreview initialIds={this.props.fallbackIds} />
        </div>
      );
    }
    return this.props.children;
  }
}
