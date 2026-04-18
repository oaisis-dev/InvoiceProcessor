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
  /** "first" (default) = only Items sheet editable; "all" = all sheets editable */
  editableSheets?: "all" | "first";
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
    getSheet, getItemsSheet, editableSheets = "first",
  } = refs;
  const disposables: Disposable[] = [];

  // Block editing based on editableSheets mode:
  // "first" = only Items sheet editable (default, legacy behavior)
  // "all" = all sheets editable (used by export page)
  // Header row (row 0) is always read-only.
  disposables.push(
    api.addEvent(
      api.Event.BeforeSheetEditStart,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (params: any) => {
        if (editableSheets === "first" && params.row === 0) {
          // Header row — read-only in review mode
          params.cancel = true;
          return;
        }
        if (editableSheets === "first") {
          const activeSheet = getSheet();
          if (!isItemsSheet(activeSheet, getItemsSheet)) {
            params.cancel = true;
          }
        }
      },
    ),
  );

  /** Check if data change events should fire for the active sheet. */
  const shouldNotify = () => {
    if (editableSheets === "all") return true;
    const activeSheet = getSheet();
    return isItemsSheet(activeSheet, getItemsSheet);
  };

  // Cell edit ended -> notify parent
  disposables.push(
    api.addEvent(
      api.Event.SheetEditEnded,
      () => {
        if (suppressRef.current) return;
        if (!shouldNotify()) return;
        onDataChangeRef.current();
      },
    ),
  );

  // Selection changed -> notify parent
  disposables.push(
    api.addEvent(
      api.Event.SelectionChanged,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (params: any) => {
        if (!shouldNotify()) return;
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

  // Clipboard paste -> notify parent
  disposables.push(
    api.addEvent(
      api.Event.ClipboardPasted,
      () => {
        if (suppressRef.current) return;
        if (!shouldNotify()) return;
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

  // Row insert/delete commands -> notify parent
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
          if (!shouldNotify()) return;
          requestAnimationFrame(() => onDataChangeRef.current());
        }
      },
    ),
  );

  return disposables;
}
