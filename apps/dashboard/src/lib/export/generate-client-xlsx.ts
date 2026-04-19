/**
 * Client-side XLSX generation from a live Univer workbook.
 * Two modes:
 *   - "values": exports computed cell values (what you see)
 *   - "formulas": exports formulas as-is (e.g. =SUM(A1:A10))
 *
 * ExcelJS is dynamically imported to avoid adding 600KB to the initial bundle.
 */

import type { UniverAPI } from "@/components/spreadsheet/univer/types";

export type ExportMode = "values" | "formulas";

export async function generateClientXlsx(
  api: UniverAPI,
  mode: ExportMode = "values",
): Promise<Blob> {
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
          ws.getColumn(c + 1).width = Math.round(colData / 7);
        }
      } catch {
        // Column width API may not be available
      }
    }

    // Read cell data
    const values = sheet.getRange(0, 0, rowCount, colCount).getValues() ?? [];

    for (let r = 0; r < values.length; r++) {
      const row = values[r];
      if (!row) continue;

      const wsRow = ws.getRow(r + 1);

      for (let c = 0; c < row.length; c++) {
        const val = row[c];
        if (val == null || val === "") continue;

        const cell = wsRow.getCell(c + 1);
        const range = sheet.getRange(r, c);

        if (mode === "formulas") {
          // Try to get the formula string from the cell
          try {
            const cellData = innerSheet.getCellData(r, c);
            const formula =
              cellData?.f ?? cellData?.si != null
                ? innerSheet.getCellFormula?.(r, c)
                : null;
            if (formula && typeof formula === "string") {
              // ExcelJS expects formula without leading '='
              const formulaStr = formula.startsWith("=")
                ? formula.slice(1)
                : formula;
              cell.value = { formula: formulaStr };
              continue;
            }
          } catch {
            // Fall through to value export
          }
        }

        // Export the computed value
        if (typeof val === "number") {
          cell.value = val;
        } else if (typeof val === "boolean") {
          cell.value = val;
        } else {
          cell.value = String(val);
        }

        // Read cell styling
        try {
          const fontWeight = range.getFontWeight?.();
          const fontStyle = range.getFontStyle?.();
          const fontSize = range.getFontSize?.();
          const fontColor = range.getFontColor?.();
          const bgColor = range.getBackground?.();
          const hAlign = range.getHorizontalAlignment?.();

          const font: Record<string, unknown> = {};
          if (fontWeight === "bold" || fontWeight === 700) font.bold = true;
          if (fontStyle === "italic") font.italic = true;
          if (fontSize && typeof fontSize === "number") font.size = fontSize;
          if (fontColor && typeof fontColor === "string" && fontColor !== "#000000") {
            font.color = { argb: "FF" + fontColor.replace("#", "") };
          }
          if (Object.keys(font).length > 0) {
            cell.font = font as Record<string, unknown>;
          }

          if (bgColor && typeof bgColor === "string" && bgColor !== "#ffffff" && bgColor !== "transparent") {
            cell.fill = {
              type: "pattern",
              pattern: "solid",
              fgColor: { argb: "FF" + bgColor.replace("#", "") },
            };
          }

          if (hAlign === "center" || hAlign === "right" || hAlign === "left") {
            cell.alignment = { horizontal: hAlign };
          }
        } catch {
          // Styling API may not be available for all cells
        }
      }

      // Style header row (always)
      if (r === 0) {
        for (let c = 0; c < row.length; c++) {
          const cell = wsRow.getCell(c + 1);
          cell.font = { ...cell.font, bold: true, size: 10 };
          if (!cell.fill || (cell.fill as { pattern?: string }).pattern !== "solid") {
            cell.fill = {
              type: "pattern",
              pattern: "solid",
              fgColor: { argb: "FFF2F2F2" },
            };
          }
        }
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
