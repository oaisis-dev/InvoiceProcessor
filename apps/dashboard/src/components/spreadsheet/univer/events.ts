// ---------------------------------------------------------------------------
// Univer event listener registration
// ---------------------------------------------------------------------------

import type { MutableRefObject } from "react";
import type { UniverAPI, UniverSheet } from "./types";

interface Disposable {
  dispose: () => void;
}

interface EventRefs {
  suppressRef: MutableRefObject<boolean>;
  onDataChangeRef: MutableRefObject<() => void>;
  onSelectionChangeRef: MutableRefObject<
    (col: number, row: number, rawValue: string) => void
  >;
  getSheet: () => UniverSheet | null;
  getItemsSheet: () => UniverSheet | null;
}

/** Check whether the given sheet is the Items sheet (first sheet). */
function isItemsSheet(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sheet: any,
  getItemsSheet: () => UniverSheet | null,
): boolean {
  const items = getItemsSheet();
  if (!items || !sheet) return false;
  try {
    return sheet.getSheetId() === items.getSheetId();
  } catch {
    return false;
  }
}

/**
 * Register all Univer event listeners. Returns an array of disposables
 * that should be cleaned up on unmount.
 */
export function registerEvents(
  api: UniverAPI,
  refs: EventRefs,
): Disposable[] {
  const {
    suppressRef, onDataChangeRef, onSelectionChangeRef,
    getSheet, getItemsSheet,
  } = refs;
  const disposables: Disposable[] = [];

  // Block editing on non-Items sheets entirely (Summary/Categories are read-only).
  // On the Items sheet, only block row 0 (column headers).
  disposables.push(
    api.addEvent(
      api.Event.BeforeSheetEditStart,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (params: any) => {
        const activeSheet = getSheet();
        if (!isItemsSheet(activeSheet, getItemsSheet)) {
          // Summary / Categories — fully read-only
          params.cancel = true;
        } else if (params.row === 0) {
          // Items header row — read-only
          params.cancel = true;
        }
      },
    ),
  );

  // Cell edit ended -> notify parent (Items sheet only)
  disposables.push(
    api.addEvent(
      api.Event.SheetEditEnded,
      () => {
        if (suppressRef.current) return;
        const activeSheet = getSheet();
        if (!isItemsSheet(activeSheet, getItemsSheet)) return;
        onDataChangeRef.current();
      },
    ),
  );

  // Selection changed -> notify parent (Items sheet only)
  disposables.push(
    api.addEvent(
      api.Event.SelectionChanged,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (params: any) => {
        const activeSheet = getSheet();
        if (!isItemsSheet(activeSheet, getItemsSheet)) return;
        const selections = params.selections;
        if (!selections || selections.length === 0) return;
        const sel = selections[0];
        const row = sel.startRow;
        const col = sel.startColumn;
        const sheet = getSheet();
        if (!sheet) return;
        const val = sheet.getRange(row, col).getValue();
        onSelectionChangeRef.current(
          col,
          row,
          val != null ? String(val) : "",
        );
      },
    ),
  );

  // Clipboard paste -> notify parent (Items sheet only)
  disposables.push(
    api.addEvent(
      api.Event.ClipboardPasted,
      () => {
        if (suppressRef.current) return;
        const activeSheet = getSheet();
        if (!isItemsSheet(activeSheet, getItemsSheet)) return;
        requestAnimationFrame(() => onDataChangeRef.current());
      },
    ),
  );

  // Ensure sort always treats row 0 as a header (hasTitle).
  // Match both possible command ID patterns from Univer's sort preset.
  disposables.push(
    api.onBeforeCommandExecute(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (command: any) => {
        const id = command.id || "";
        if (
          (id === "sheet.command.sort-range" ||
            id === "sheets-sort.command.sort-range") &&
          command.params
        ) {
          command.params.hasTitle = true;
        }
      },
    ),
  );

  // Row insert/delete commands -> notify parent (Items sheet only)
  disposables.push(
    api.onCommandExecuted(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (command: any) => {
        const id = command.id || "";
        if (
          id.includes("insert-row") ||
          id.includes("remove-row") ||
          id.includes("InsertRow") ||
          id.includes("RemoveRow")
        ) {
          if (suppressRef.current) return;
          const activeSheet = getSheet();
          if (!isItemsSheet(activeSheet, getItemsSheet)) return;
          requestAnimationFrame(() => onDataChangeRef.current());
        }
      },
    ),
  );

  return disposables;
}
