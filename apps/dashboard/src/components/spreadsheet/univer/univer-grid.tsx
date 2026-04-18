"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import type { SpreadsheetGridHandle, SpreadsheetGridProps, UniverAPI } from "./types";
import { toWorkbookData, replaceWorkbook, readGridData } from "./workbook-data";
import { registerEvents } from "./events";
import { searchCells, clearSearchHighlights } from "./search";
import { injectRibbonTabs } from "./inject-ribbon-tabs";
import type { SearchHighlight } from "./search";
import "./univer.css";

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export const SpreadsheetGrid = forwardRef<
  SpreadsheetGridHandle,
  SpreadsheetGridProps
>(function SpreadsheetGrid(
  // columnHeaders not used by Univer (jspreadsheet used it for sort-header workaround)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  { data, columns, columnHeaders, minRows, enabled, onDataChange, onSelectionChange, extraSheets, editableSheets, onApiReady },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const univerAPIRef = useRef<UniverAPI>(null);
  const suppressRef = useRef(false);
  const searchHighlightsRef = useRef<SearchHighlight[]>([]);

  // Keep latest callbacks/config in refs so event handlers see current values
  const onDataChangeRef = useRef(onDataChange);
  onDataChangeRef.current = onDataChange;
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;
  const columnsRef = useRef(columns);
  columnsRef.current = columns;
  const minRowsRef = useRef(minRows);
  minRowsRef.current = minRows;
  const extraSheetsRef = useRef(extraSheets);
  extraSheetsRef.current = extraSheets;
  const editableSheetsRef = useRef(editableSheets);
  editableSheetsRef.current = editableSheets;
  const onApiReadyRef = useRef(onApiReady);
  onApiReadyRef.current = onApiReady;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const getSheet = (): any | null => {
    const api = univerAPIRef.current;
    if (!api) return null;
    return api.getActiveWorkbook()?.getActiveSheet() ?? null;
  };

  /** Get the Items sheet (first sheet) regardless of which tab is active. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const getItemsSheet = (): any | null => {
    const api = univerAPIRef.current;
    if (!api) return null;
    const wb = api.getActiveWorkbook();
    if (!wb) return null;
    const sheets = wb.getSheets();
    return sheets?.[0] ?? null;
  };

  // -------------------------------------------------------------------------
  // Imperative handle
  // -------------------------------------------------------------------------

  useImperativeHandle(ref, () => ({
    getData() {
      const sheet = getItemsSheet();
      if (!sheet) return [];
      return readGridData(sheet);
    },

    setData(newData: (string | number)[][]) {
      const api = univerAPIRef.current;
      if (!api) return;
      suppressRef.current = true;
      replaceWorkbook(api, newData, columnsRef.current, minRowsRef.current, extraSheetsRef.current);
      suppressRef.current = false;
    },

    getCellValue(col: number, row: number) {
      const sheet = getItemsSheet();
      if (!sheet) return null;
      const val = sheet.getRange(row, col).getValue();
      return val != null ? String(val) : null;
    },

    setCellValue(col: number, row: number, value: string | number) {
      const sheet = getItemsSheet();
      if (!sheet) return;
      sheet.getRange(row, col).setValue(value);
    },

    selectCell(col: number, row: number) {
      const sheet = getItemsSheet();
      if (!sheet) return;
      sheet.getRange(row, col).activate();
    },

    focusGrid() {
      containerRef.current?.querySelector<HTMLElement>("canvas")?.focus();
    },

    searchCells(query: string) {
      clearSearchHighlights(getSheet(), searchHighlightsRef.current);
      if (!query) return null;
      const sheet = getSheet();
      if (!sheet) return null;
      return searchCells(sheet, query, searchHighlightsRef.current);
    },

    clearSearchHighlights() {
      clearSearchHighlights(getSheet(), searchHighlightsRef.current);
    },

    getContainer() {
      return containerRef.current;
    },
  }));

  // -------------------------------------------------------------------------
  // Mount Univer
  // -------------------------------------------------------------------------

  useEffect(() => {
    if (!containerRef.current || univerAPIRef.current || !enabled) return;
    let mounted = true;
    const disposables: { dispose: () => void }[] = [];

    // Suppress harmless Univer internal "column width" warning
    const origError = console.error;
    console.error = (...args: unknown[]) => {
      if (typeof args[0] === "string" && args[0].includes("column width is less than 0")) return;
      origError.apply(console, args);
    };

    (async () => {
      // Load all Univer modules in parallel (was 13 sequential imports)
      const [
        { createUniver, LocaleType, mergeLocales },
        { UniverSheetsCorePreset },
        { UniverSheetsFindReplacePreset },
        { UniverSheetsSortPreset },
        { UniverSheetsFilterPreset },
        { UniverSheetsConditionalFormattingPreset },
        { UniverSheetsDataValidationPreset },
        sheetsLocale,
        findReplaceLocale,
        sortLocale,
        filterLocale,
        cfLocale,
        dvLocale,
      ] = await Promise.all([
        import("@univerjs/presets"),
        import("@univerjs/preset-sheets-core"),
        import("@univerjs/preset-sheets-find-replace"),
        import("@univerjs/preset-sheets-sort"),
        import("@univerjs/preset-sheets-filter"),
        import("@univerjs/preset-sheets-conditional-formatting"),
        import("@univerjs/preset-sheets-data-validation"),
        import("@univerjs/preset-sheets-core/locales/en-US"),
        import("@univerjs/preset-sheets-find-replace/locales/en-US"),
        import("@univerjs/preset-sheets-sort/locales/en-US"),
        import("@univerjs/preset-sheets-filter/locales/en-US"),
        import("@univerjs/preset-sheets-conditional-formatting/locales/en-US"),
        import("@univerjs/preset-sheets-data-validation/locales/en-US"),
      ]);

      const sheetsEnUS = sheetsLocale.default;
      const findReplaceEnUS = findReplaceLocale.default;
      const sortEnUS = sortLocale.default;
      const filterEnUS = filterLocale.default;
      const cfEnUS = cfLocale.default;
      const dvEnUS = dvLocale.default;

      // CSS imports (fire-and-forget, parallel)
      void Promise.all([
        import("@univerjs/preset-sheets-core/lib/index.css" as string),
        import("@univerjs/preset-sheets-find-replace/lib/index.css" as string),
        import("@univerjs/preset-sheets-filter/lib/index.css" as string),
        import("@univerjs/preset-sheets-conditional-formatting/lib/index.css" as string),
        import("@univerjs/preset-sheets-data-validation/lib/index.css" as string),
      ]);

      if (!mounted || !containerRef.current) return;

      const { univer, univerAPI } = createUniver({
        locale: LocaleType.EN_US,
        locales: {
          [LocaleType.EN_US]: mergeLocales(
            sheetsEnUS, findReplaceEnUS, sortEnUS, filterEnUS, cfEnUS, dvEnUS,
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

      // Notify parent that the API is ready
      onApiReadyRef.current?.(univerAPI);

      // Create workbook with initial data
      univerAPI.createWorkbook(toWorkbookData(data, columns, minRows, extraSheets));

      // Inject Start / Formulas / Data tabs into toolbar row
      if (containerRef.current) {
        const cleanupTabs = injectRibbonTabs(containerRef.current, univer);
        disposables.push({ dispose: cleanupTabs });
      }

      // Register all event listeners
      disposables.push(
        ...registerEvents(univerAPI, {
          suppressRef,
          onDataChangeRef,
          onSelectionChangeRef,
          getSheet,
          getItemsSheet,
          editableSheets: editableSheetsRef.current,
        }),
      );
    })();

    return () => {
      mounted = false;
      console.error = origError;
      for (const d of disposables) {
        try { d.dispose(); } catch { /* ignore */ }
      }
      if (univerAPIRef.current) {
        try {
          univerAPIRef.current.dispose();
        } catch {
          // Ignore cleanup errors
        }
        univerAPIRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  // -------------------------------------------------------------------------
  // Sync external data changes (undo/redo/reset) into the spreadsheet
  // -------------------------------------------------------------------------

  useEffect(() => {
    const api = univerAPIRef.current;
    if (!api) return;
    const sheet = getItemsSheet();
    if (!sheet) return;

    // Compare Items sheet data with incoming prop.
    // readGridData already normalizes nulls to "", so only normalize `data`.
    const currentJson = JSON.stringify(readGridData(sheet));
    const incomingJson = JSON.stringify(
      data.map((row) => row.map((v) => (v != null ? v : ""))),
    );

    if (currentJson === incomingJson) return;

    suppressRef.current = true;
    replaceWorkbook(api, data, columns, minRows, extraSheets);
    suppressRef.current = false;
  }, [data, columns, minRows, extraSheets]);

  return (
    <div
      ref={containerRef}
      className="invoice-spreadsheet univer-host flex-1 min-h-0 overflow-auto"
    />
  );
});
