"use client";

/**
 * UniverMount — owns the Univer lifecycle inside the export preview.
 *
 * All @univerjs/* runtime AND CSS imports live here so that dynamic-importing
 * this module is sufficient to keep Univer out of the main Next.js bundle.
 * Nothing in this file is referenced statically from server components or
 * from the client barrel (see ./index.tsx which uses next/dynamic).
 *
 * The mount accepts a pre-built IWorkbookData object produced by
 * buildWorkbookData() — that module is pure, type-only, and cheap to import.
 */

import { useRef } from "react";
import type { IWorkbookData } from "@univerjs/presets";
import { useMountEffect } from "@/hooks/use-mount-effect";

// ---- Univer stylesheets (scoped by .export-grid-root in univer-theme.css) ----
// CSS paths verified against:
//   node_modules/@univerjs/preset-sheets-core/lib/index.css
// The `@univerjs/presets/lib/styles/preset.css` path mentioned in the task
// spec does NOT exist in 0.20 — only per-preset bundles under
// @univerjs/presets/lib/styles/preset-sheets-core.css, and the equivalent
// file inside @univerjs/preset-sheets-core/lib/index.css. We use the latter
// because it's the canonical shipping path referenced by the preset
// package itself.
import "@univerjs/preset-sheets-core/lib/index.css";

interface UniverMountProps {
  workbookData: IWorkbookData;
  /**
   * Ignored for now — the chrome owns the document title. Kept on the
   * props interface so callers can pass it through without a lint error
   * and so a future Univer title-binding can plug in without breaking
   * the call site.
   */
  documentTitle: string;
  /** Callback to hand the primary-button click back up to the chrome. */
  onDownload: () => void;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function UniverMount({ workbookData, documentTitle, onDownload }: UniverMountProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const univerAPIRef = useRef<any>(null);

  useMountEffect(() => {
    if (!containerRef.current || univerAPIRef.current) return;
    let mounted = true;

    (async () => {
      // Dynamic imports keep Univer out of the main bundle.
      const { createUniver, LocaleType, mergeLocales, defaultTheme } = await import(
        "@univerjs/presets"
      );
      const { UniverSheetsCorePreset } = await import(
        "@univerjs/preset-sheets-core"
      );
      const sheetsEnUS = (
        await import("@univerjs/preset-sheets-core/locales/en-US")
      ).default;

      if (!mounted || !containerRef.current) return;

      const { univerAPI } = createUniver({
        locale: LocaleType.EN_US,
        locales: {
          [LocaleType.EN_US]: mergeLocales(sheetsEnUS),
        },
        theme: defaultTheme,
        presets: [
          UniverSheetsCorePreset({
            container: containerRef.current,
            // Hide Univer's own app-level header — our Lido chrome provides
            // file/edit/view, document title, and primary action.
            header: false,
            // Keep Univer's toolbar so real number-format / bold / fill /
            // alignment buttons work on the grid. The chrome's toolbar row
            // renders Lido-style stubs above this for visual parity.
            toolbar: true,
            // Keep Univer's built-in formula bar — disabling it strips
            // name-box editing and function input. Our chrome formula bar
            // is a decorative stub above it.
            formulaBar: true,
            footer: { sheetBar: true, statisticBar: true },
            contextMenu: true,
          }),
        ],
      });

      if (!mounted) {
        univerAPI.dispose();
        return;
      }
      univerAPIRef.current = univerAPI;

      // IWorkbookData from @univerjs/presets and from @univerjs/sheets'
      // facade are structurally identical but nominally distinct — cast
      // through unknown to satisfy the narrower facade type without
      // pulling the sheets package into this file.
      univerAPI.createWorkbook(workbookData as unknown as Parameters<typeof univerAPI.createWorkbook>[0]);
    })().catch((err) => {
      // Let the outer error boundary catch this by rethrowing asynchronously.
      // A setTimeout(0) inside a hook would dodge the boundary, so we
      // explicitly surface via throw, which propagates to the React
      // error boundary in univer-grid-client.tsx.
      console.error("[export] Univer mount failed:", err);
      throw err;
    });

    return () => {
      mounted = false;
      if (univerAPIRef.current) {
        try {
          univerAPIRef.current.dispose();
        } catch {
          // Ignore cleanup errors.
        }
        univerAPIRef.current = null;
      }
    };
  });

  return <div ref={containerRef} className="export-grid-univer-mount" />;
}
