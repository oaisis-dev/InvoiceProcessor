"use client";

/**
 * Client-only wrapper that mounts the Univer grid inside its Lido chrome,
 * guarded by a React error boundary. On any mount/render failure — missing
 * canvas in the environment, Univer version skew, OOM on a huge payload —
 * we fall back to the plain HTML table preview so the user still has a
 * working surface + download path.
 *
 * Imported via next/dynamic (see ./index.tsx) so neither Univer nor this
 * file ever ends up in the main bundle.
 */

import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import type { IWorkbookData } from "@univerjs/presets";
import { UniverChrome } from "./univer-chrome";
import { UniverMount } from "./univer-mount";
import { FallbackTablePreview } from "../fallback-table-preview";

interface UniverGridClientProps {
  workbookData: IWorkbookData;
  documentTitle: string;
  onDownload: () => void;
  /** Passed through to the fallback table preview when the boundary trips. */
  initialIds: string[];
}

export default function UniverGridClient({
  workbookData,
  documentTitle,
  onDownload,
  initialIds,
}: UniverGridClientProps) {
  return (
    <UniverErrorBoundary fallbackIds={initialIds}>
      <UniverChrome defaultTitle={documentTitle} onDownload={onDownload}>
        <UniverMount
          workbookData={workbookData}
          documentTitle={documentTitle}
          onDownload={onDownload}
        />
      </UniverChrome>
    </UniverErrorBoundary>
  );
}

// ---------------------------------------------------------------------------
// Error boundary — class-based because react-error-boundary is not installed
// and React 19 still requires a class for component-level error boundaries.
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
        err instanceof Error ? err.message : "The spreadsheet view failed to load.",
    };
  }

  componentDidCatch(err: unknown, info: ErrorInfo): void {
    console.error("[export] Univer grid error:", err, info);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col gap-3 -mt-2">
          <div className="mx-4 sm:mx-6 lg:mx-8 rounded-lg border border-amber-500/40 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200 flex items-start gap-3">
            <AlertTriangle className="size-4 mt-0.5 shrink-0" />
            <div>
              The spreadsheet view failed to load; showing a simplified table
              instead. Download still works.
              <div className="mt-1 text-xs opacity-75">{this.state.message}</div>
            </div>
          </div>
          <FallbackTablePreview initialIds={this.props.fallbackIds} />
        </div>
      );
    }
    return this.props.children;
  }
}
