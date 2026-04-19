/**
 * Shared Excel styling theme for light/dark mode exports.
 *
 * Pass `theme: "dark"` from the frontend when the user has dark mode active;
 * the generators use these palettes for header fills, borders, fonts, and
 * category-group highlights.
 */

import type ExcelJS from "exceljs";

export type XlsxTheme = "light" | "dark";

export interface XlsxPalette {
  headerFill: ExcelJS.FillPattern;
  headerFont: Partial<ExcelJS.Font>;
  headerBorder: Partial<ExcelJS.Borders>;
  categoryFill: ExcelJS.FillPattern;
  thinBorder: Partial<ExcelJS.Borders>;
  subtotalBorder: Partial<ExcelJS.Borders>;
  totalBorder: Partial<ExcelJS.Borders>;
  /** Default font color for data cells (undefined = Excel's default black). */
  dataFont: Partial<ExcelJS.Font>;
  /** Optional worksheet tab color. */
  tabColor: string;
}

const LIGHT: XlsxPalette = {
  headerFill: { type: "pattern", pattern: "solid", fgColor: { argb: "F3F4F6" } },
  headerFont: { bold: true, color: { argb: "111827" } },
  headerBorder: { bottom: { style: "thin", color: { argb: "D1D5DB" } } },
  categoryFill: { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8E1" } },
  thinBorder: { bottom: { style: "thin", color: { argb: "D1D5DB" } } },
  subtotalBorder: { top: { style: "thin", color: { argb: "9CA3AF" } } },
  totalBorder: { top: { style: "double", color: { argb: "374151" } } },
  dataFont: {},
  tabColor: "4F46E5",
};

const DARK: XlsxPalette = {
  headerFill: { type: "pattern", pattern: "solid", fgColor: { argb: "1F2937" } },
  headerFont: { bold: true, color: { argb: "F9FAFB" } },
  headerBorder: { bottom: { style: "thin", color: { argb: "374151" } } },
  categoryFill: { type: "pattern", pattern: "solid", fgColor: { argb: "422006" } },
  thinBorder: { bottom: { style: "thin", color: { argb: "374151" } } },
  subtotalBorder: { top: { style: "thin", color: { argb: "6B7280" } } },
  totalBorder: { top: { style: "double", color: { argb: "D1D5DB" } } },
  dataFont: { color: { argb: "E5E7EB" } },
  tabColor: "6366F1",
};

export function getXlsxPalette(theme: XlsxTheme = "light"): XlsxPalette {
  return theme === "dark" ? DARK : LIGHT;
}
