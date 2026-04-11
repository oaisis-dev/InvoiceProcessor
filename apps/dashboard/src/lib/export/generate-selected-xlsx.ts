/**
 * Generate an .xlsx workbook from pre-built export rows.
 *
 * This module is intentionally dumb: it does not resolve values, it does
 * not call formatCell(), and it does not know what an invoice is. All of
 * that lives in `build-rows.ts` so the preview and the file are guaranteed
 * to show the same cell values.
 */

import ExcelJS from "exceljs";
import type { ExportColumn } from "./load-columns";
import type { ExportRow } from "./build-rows";

export type { SelectedExportInvoice } from "./build-rows";

const HEADER_FILL: ExcelJS.FillPattern = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "F3F4F6" },
};
const HEADER_BORDER: Partial<ExcelJS.Borders> = {
  bottom: { style: "thin", color: { argb: "D1D5DB" } },
};

export async function generateSelectedInvoicesXlsx(
  columns: ExportColumn[],
  rows: ExportRow[],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Invoices");

  // --- Header row ---
  const headerRow = sheet.addRow(columns.map((c) => c.display_name));
  headerRow.eachCell((cell) => {
    cell.font = { bold: true };
    cell.fill = HEADER_FILL;
    cell.border = HEADER_BORDER;
  });
  sheet.views = [{ state: "frozen", ySplit: 1, xSplit: 0 }];

  // --- Data rows ---
  for (const row of rows) {
    const excelRow = sheet.addRow(row.cells.map((c) => c.raw));
    row.cells.forEach((cell, idx) => {
      const target = excelRow.getCell(idx + 1);
      if (cell.numFmt) target.numFmt = cell.numFmt;
      if (cell.align === "right") {
        target.alignment = { horizontal: "right" };
      }
    });
  }

  // --- Auto-width ---
  sheet.columns.forEach((col) => {
    let maxLen = 10;
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      const len =
        cell.value instanceof Date
          ? 10
          : String(cell.value ?? "").length;
      if (len > maxLen) maxLen = len;
    });
    col.width = Math.min(maxLen + 2, 40);
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
