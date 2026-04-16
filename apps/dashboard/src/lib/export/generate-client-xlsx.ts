/**
 * Client-side XLSX generation from a live Univer workbook.
 * Reads cell values and basic formatting, produces a downloadable .xlsx via ExcelJS.
 * ExcelJS is dynamically imported to avoid adding 600KB to the initial bundle.
 */

import type { UniverAPI } from "@/components/spreadsheet/univer/types";

export async function generateClientXlsx(api: UniverAPI): Promise<Blob> {
  const ExcelJS = await import("exceljs");
  const workbook = new ExcelJS.Workbook();

  const wb = api.getActiveWorkbook();
  if (!wb) throw new Error("No active workbook");

  const sheets = wb.getSheets();
  if (!sheets || sheets.length === 0) throw new Error("No sheets found");

  for (const sheet of sheets) {
    const sheetName = sheet.getSheetName?.() ?? sheet.getName?.() ?? "Sheet";
    const ws = workbook.addWorksheet(sheetName);

    const innerSheet = sheet.getSheet();
    const rowCount = innerSheet.getRowCount();
    const colCount = innerSheet.getColumnCount();

    if (rowCount === 0 || colCount === 0) continue;

    // Read column widths
    for (let c = 0; c < colCount; c++) {
      try {
        const colData = innerSheet.getColumnWidth?.(c);
        if (colData && typeof colData === "number") {
          ws.getColumn(c + 1).width = Math.round(colData / 7); // Univer px to Excel char width
        }
      } catch {
        // Column width API may not be available
      }
    }

    // Read cell values
    const values = sheet.getRange(0, 0, rowCount, colCount).getValues() ?? [];

    for (let r = 0; r < values.length; r++) {
      const row = values[r];
      if (!row) continue;

      const wsRow = ws.getRow(r + 1);

      for (let c = 0; c < row.length; c++) {
        const val = row[c];
        if (val == null || val === "") continue;

        const cell = wsRow.getCell(c + 1);

        // Set value, preserving numeric types
        if (typeof val === "number") {
          cell.value = val;
        } else if (typeof val === "boolean") {
          cell.value = val;
        } else {
          cell.value = String(val);
        }
      }

      // Style header row
      if (r === 0) {
        wsRow.font = { bold: true, size: 10 };
        wsRow.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFF2F2F2" },
        };
        wsRow.border = {
          bottom: { style: "thin", color: { argb: "FFD0D0D0" } },
        };
      }

      wsRow.commit();
    }

    // Freeze header row
    ws.views = [{ state: "frozen", ySplit: 1, xSplit: 0 }];

    // Auto-fit columns if no width was set
    ws.columns.forEach((col) => {
      if (!col.width || col.width < 8) {
        col.width = 14;
      }
    });
  }

  // Generate blob
  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

/** Download a blob as a file. */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
