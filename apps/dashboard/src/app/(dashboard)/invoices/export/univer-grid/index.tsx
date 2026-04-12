"use client";

/**
 * Barrel for the Lido-style Univer preview. Exposes:
 *   - UniverGrid: dynamic-imported, SSR-disabled wrapper; the only entry point
 *     callers should use. Keeps all @univerjs/* code out of the main bundle.
 *   - GridSkeleton: full-viewport pulse skeleton shown while the Univer chunk
 *     is being fetched AND while the preview fetch is in flight.
 */

import dynamic from "next/dynamic";
import type { IWorkbookData } from "@univerjs/presets";

// Re-export the skeleton separately so server components / other client
// components can render it without pulling the dynamic chunk.
export { GridSkeleton } from "./grid-skeleton";
import { GridSkeleton } from "./grid-skeleton";

export interface UniverGridProps {
  workbookData: IWorkbookData;
  documentTitle: string;
  onDownload: () => void;
  initialIds: string[];
}

export const UniverGrid = dynamic(
  () => import("./univer-grid-client").then((m) => m.default),
  {
    ssr: false,
    loading: () => <GridSkeleton />,
  },
);
