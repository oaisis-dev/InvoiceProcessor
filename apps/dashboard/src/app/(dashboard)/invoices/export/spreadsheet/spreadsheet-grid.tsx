"use client";

import { useMemo } from "react";

// ---------------------------------------------------------------------------
// Types matching the preview response shape
// ---------------------------------------------------------------------------

interface GridColumn {
  field_key: string;
  display_name: string;
  value_type_code: string;
}

interface GridCell {
  display: string;
  align: "right" | null;
}

interface GridRow {
  cells: GridCell[];
}

interface ActiveCell {
  col: number;
  row: number;
}

interface SpreadsheetGridProps {
  columns: GridColumn[];
  rows: GridRow[];
  activeCell: ActiveCell;
  onCellClick: (cell: ActiveCell) => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const COL_MIN_PX = 80;
const COL_MAX_PX = 300;
const COL_PX_PER_CHAR = 8;
const COL_PAD_PX = 24;
const ROW_HEADER_WIDTH = 36;
const MIN_DISPLAY_ROWS = 50;

/** Convert 0-based column index to spreadsheet letter (A, B, ... Z, AA, ...) */
function colToLetter(col: number): string {
  let s = "";
  let n = col;
  while (n >= 0) {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  }
  return s;
}

function computeColumnWidths(
  columns: GridColumn[],
  rows: GridRow[],
): number[] {
  return columns.map((col, c) => {
    let longest = col.display_name.length;
    for (const row of rows) {
      const cellLen = row.cells[c]?.display?.length ?? 0;
      if (cellLen > longest) longest = cellLen;
    }
    const raw = longest * COL_PX_PER_CHAR + COL_PAD_PX;
    return Math.max(COL_MIN_PX, Math.min(COL_MAX_PX, raw));
  });
}

function isCurrencyLike(typeCode: string): boolean {
  return typeCode === "currency_amount" || typeCode === "number";
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function SpreadsheetGrid({
  columns,
  rows,
  activeCell,
  onCellClick,
}: SpreadsheetGridProps) {
  const colWidths = useMemo(
    () => computeColumnWidths(columns, rows),
    [columns, rows],
  );

  // Total rows = data rows + empty fill rows (at least MIN_DISPLAY_ROWS)
  const totalRows = Math.max(rows.length + 1, MIN_DISPLAY_ROWS); // +1 for header

  // Build display row indices: row 0 = header, 1..rows.length = data, rest = empty
  const rowIndices = useMemo(() => {
    const arr: number[] = [];
    for (let i = 0; i < totalRows; i++) arr.push(i);
    return arr;
  }, [totalRows]);

  const totalWidth =
    ROW_HEADER_WIDTH + colWidths.reduce((s, w) => s + w, 0);

  return (
    <div className="relative flex-1 min-h-0 overflow-auto bg-white">
      <div style={{ minWidth: totalWidth }}>
        <table
          className="border-collapse"
          style={{ fontFamily: "Arial, sans-serif", fontSize: 12 }}
        >
          {/* Column header row */}
          <thead>
            <tr>
              {/* Top-left corner cell */}
              <th
                className="sticky top-0 left-0 z-30"
                style={{
                  width: ROW_HEADER_WIDTH,
                  minWidth: ROW_HEADER_WIDTH,
                  height: 22,
                  backgroundColor: "#f8f9fa",
                  borderRight: "1px solid #c0c0c0",
                  borderBottom: "1px solid #c0c0c0",
                }}
              />
              {columns.map((col, c) => {
                const isActiveCol = activeCell.col === c;
                return (
                  <th
                    key={col.field_key}
                    className="sticky top-0 z-20 select-none"
                    style={{
                      width: colWidths[c],
                      minWidth: colWidths[c],
                      height: 22,
                      backgroundColor: isActiveCol ? "#d3e3fd" : "#f8f9fa",
                      borderRight: "1px solid #c0c0c0",
                      borderBottom: "1px solid #c0c0c0",
                      fontSize: 11,
                      color: "#636363",
                      fontWeight: 400,
                      textAlign: "center",
                      padding: "0 2px",
                    }}
                  >
                    {colToLetter(c)}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rowIndices.map((rowIdx) => {
              const isHeaderRow = rowIdx === 0;
              const dataIdx = rowIdx - 1; // -1 because row 0 is header
              const dataRow = !isHeaderRow && dataIdx < rows.length ? rows[dataIdx] : null;
              const isActiveRow = activeCell.row === rowIdx;
              // Display row number: row 0 shows "1", row 1 shows "2", etc.
              const rowNumber = rowIdx + 1;

              return (
                <tr key={rowIdx}>
                  {/* Row header */}
                  <td
                    className="sticky left-0 z-10 select-none"
                    style={{
                      width: ROW_HEADER_WIDTH,
                      minWidth: ROW_HEADER_WIDTH,
                      height: 22,
                      backgroundColor: isActiveRow ? "#d3e3fd" : "#f8f9fa",
                      borderRight: "1px solid #c0c0c0",
                      borderBottom: "1px solid #e0e0e0",
                      fontSize: 11,
                      color: "#636363",
                      textAlign: "center",
                      padding: 0,
                    }}
                  >
                    {rowNumber}
                  </td>

                  {/* Data cells */}
                  {columns.map((col, c) => {
                    const isActive =
                      activeCell.col === c && activeCell.row === rowIdx;
                    let displayValue = "";
                    let textAlign: "left" | "right" = "left";
                    let isMuted = false;

                    if (isHeaderRow) {
                      displayValue = col.display_name;
                    } else if (dataRow) {
                      const cell = dataRow.cells[c];
                      if (cell && cell.display !== "") {
                        displayValue = cell.display;
                        textAlign =
                          cell.align === "right" || isCurrencyLike(col.value_type_code)
                            ? "right"
                            : "left";
                      } else {
                        displayValue = "\u2014";
                        isMuted = true;
                      }
                    }

                    return (
                      <td
                        key={col.field_key}
                        onClick={() => onCellClick({ col: c, row: rowIdx })}
                        className="cursor-cell"
                        style={{
                          height: 22,
                          borderRight: "1px solid #e0e0e0",
                          borderBottom: "1px solid #e0e0e0",
                          padding: "2px 6px",
                          textAlign,
                          fontWeight: isHeaderRow ? 700 : 400,
                          backgroundColor: isHeaderRow
                            ? "#f1f3f4"
                            : "white",
                          color: isMuted ? "#80868b" : "#202124",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          maxWidth: colWidths[c],
                          outline: isActive
                            ? "2px solid #1a73e8"
                            : "none",
                          outlineOffset: -2,
                        }}
                      >
                        {displayValue}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
