import { useCallback } from "react";
import type { UniverAPI } from "@/components/spreadsheet/univer/types";
import { toast } from "@/lib/toast";

/**
 * Wraps Univer API command execution into stable callbacks for menus/toolbar.
 * Each command is wrapped in a try/catch since Univer commands can fail silently.
 */
export function useSpreadsheetCommands(api: UniverAPI | null) {
  const exec = useCallback(
    (commandId: string, params?: Record<string, unknown>) => {
      if (!api) return;
      try {
        api.executeCommand(commandId, params);
      } catch {
        // Silently ignore — some commands may not be available
      }
    },
    [api],
  );

  const undo = useCallback(() => exec("sheet.command.undo"), [exec]);
  const redo = useCallback(() => exec("sheet.command.redo"), [exec]);

  const cut = useCallback(() => {
    document.execCommand("cut");
  }, []);
  const copy = useCallback(() => {
    document.execCommand("copy");
  }, []);
  const paste = useCallback(() => {
    document.execCommand("paste");
  }, []);

  const findReplace = useCallback(
    () => exec("sheet.operation.open-find-replace"),
    [exec],
  );

  const selectAll = useCallback(() => {
    if (!api) return;
    try {
      const wb = api.getActiveWorkbook();
      const sheet = wb?.getActiveSheet();
      if (!sheet) return;
      const rowCount = sheet.getSheet().getRowCount();
      const colCount = sheet.getSheet().getColumnCount();
      sheet.getRange(0, 0, rowCount, colCount).activate();
    } catch {
      // ignore
    }
  }, [api]);

  const insertRowAbove = useCallback(
    () => exec("sheet.command.insert-row-before"),
    [exec],
  );
  const insertRowBelow = useCallback(
    () => exec("sheet.command.insert-row-after"),
    [exec],
  );
  const insertColumnLeft = useCallback(
    () => exec("sheet.command.insert-col-before"),
    [exec],
  );
  const insertColumnRight = useCallback(
    () => exec("sheet.command.insert-col-after"),
    [exec],
  );

  const deleteRows = useCallback(
    () => exec("sheet.command.remove-row"),
    [exec],
  );
  const deleteColumns = useCallback(
    () => exec("sheet.command.remove-col"),
    [exec],
  );

  const clearCellContents = useCallback(
    () => exec("sheet.command.clear-selection-content"),
    [exec],
  );
  const clearFormatting = useCallback(
    () => exec("sheet.command.clear-selection-format"),
    [exec],
  );

  const sort = useCallback(
    () => exec("sheet.command.sort-range"),
    [exec],
  );
  const filter = useCallback(
    () => exec("sheet.command.toggle-auto-filter"),
    [exec],
  );

  const freezeTopRow = useCallback(() => {
    if (!api) return;
    try {
      const wb = api.getActiveWorkbook();
      const sheet = wb?.getActiveSheet();
      if (!sheet) return;
      exec("sheet.command.set-frozen", {
        startRow: 1,
        startColumn: 0,
        xSplit: 0,
        ySplit: 1,
      });
    } catch {
      // ignore
    }
  }, [api, exec]);

  const freezeFirstColumn = useCallback(() => {
    if (!api) return;
    try {
      exec("sheet.command.set-frozen", {
        startRow: 0,
        startColumn: 1,
        xSplit: 1,
        ySplit: 0,
      });
    } catch {
      // ignore
    }
  }, [api, exec]);

  const zoomIn = useCallback(() => {
    if (!api) return;
    try {
      const wb = api.getActiveWorkbook();
      const sheet = wb?.getActiveSheet();
      if (!sheet) return;
      const currentZoom = sheet.getZoom?.() ?? 100;
      sheet.setZoom?.(Math.min(currentZoom + 25, 200));
    } catch {
      // ignore
    }
  }, [api]);

  const zoomOut = useCallback(() => {
    if (!api) return;
    try {
      const wb = api.getActiveWorkbook();
      const sheet = wb?.getActiveSheet();
      if (!sheet) return;
      const currentZoom = sheet.getZoom?.() ?? 100;
      sheet.setZoom?.(Math.max(currentZoom - 25, 50));
    } catch {
      // ignore
    }
  }, [api]);

  const resetZoom = useCallback(() => {
    if (!api) return;
    try {
      const wb = api.getActiveWorkbook();
      const sheet = wb?.getActiveSheet();
      if (!sheet) return;
      sheet.setZoom?.(100);
    } catch {
      // ignore
    }
  }, [api]);

  const print = useCallback(() => {
    window.print();
  }, []);

  const dataValidation = useCallback(
    () => {
      exec("sheet.operation.open-data-validation-panel");
      toast.info("Data validation panel opened");
    },
    [exec],
  );

  const conditionalFormatting = useCallback(
    () => {
      exec("sheet.operation.open-cf-panel");
      toast.info("Conditional formatting panel opened");
    },
    [exec],
  );

  return {
    undo,
    redo,
    cut,
    copy,
    paste,
    findReplace,
    selectAll,
    insertRowAbove,
    insertRowBelow,
    insertColumnLeft,
    insertColumnRight,
    deleteRows,
    deleteColumns,
    clearCellContents,
    clearFormatting,
    sort,
    filter,
    freezeTopRow,
    freezeFirstColumn,
    zoomIn,
    zoomOut,
    resetZoom,
    print,
    dataValidation,
    conditionalFormatting,
  };
}
