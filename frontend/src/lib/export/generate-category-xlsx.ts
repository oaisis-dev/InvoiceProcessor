import ExcelJS from "exceljs";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CategoryExportInvoice {
  id: string;
  vendor_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
}

export interface CategoryExportLineItem {
  invoice_id: string;
  item_code: string | null;
  description: string | null;
  quantity: number | null;
  size: string | null;
  unit: string | null;
  unit_price: number | null;
  extended_price: number | null;
  category: string | null;
  account: number | null;
  sub_account: number | null;
}

export interface CategoryExportFilters {
  status?: string;
  search?: string;
  source?: string;
  duplicateStatus?: string;
  dateFrom?: string;
  dateTo?: string;
}

// ---------------------------------------------------------------------------
// Style constants (shared with generate-xlsx.ts pattern)
// ---------------------------------------------------------------------------

const CURRENCY_FORMAT = "$#,##0.00";
const BOLD: Partial<ExcelJS.Font> = { bold: true };
const HEADER_FILL: ExcelJS.FillPattern = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "F3F4F6" },
};
const CATEGORY_FILL: ExcelJS.FillPattern = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFF8E1" },
};
const THIN_BORDER: Partial<ExcelJS.Borders> = {
  bottom: { style: "thin", color: { argb: "D1D5DB" } },
};
const SUBTOTAL_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "9CA3AF" } },
};
const GRAND_TOTAL_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "double", color: { argb: "374151" } },
};

const COLUMNS = [
  "Invoice #",
  "Vendor",
  "Date",
  "Item Code",
  "Description",
  "Qty",
  "Size",
  "Unit",
  "Unit Price",
  "Ext Price",
  "Account",
  "Sub Acct",
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function buildFilterSummary(filters: CategoryExportFilters): string {
  const parts: string[] = [];

  if (filters.dateFrom || filters.dateTo) {
    const from = filters.dateFrom ?? "...";
    const to = filters.dateTo ?? "...";
    parts.push(`Date Range: ${from} \u2013 ${to}`);
  }

  if (filters.status) {
    parts.push(`Status: ${filters.status}`);
  } else {
    parts.push("Status: All");
  }

  if (filters.source) {
    parts.push(`Source: ${filters.source}`);
  }

  if (filters.search) {
    parts.push(`Search: "${filters.search}"`);
  }

  if (filters.duplicateStatus) {
    parts.push(`Duplicate: ${filters.duplicateStatus}`);
  }

  return parts.join(" | ");
}

// ---------------------------------------------------------------------------
// Main generator
// ---------------------------------------------------------------------------

export async function generateCategoryXlsx(
  invoices: CategoryExportInvoice[],
  lineItems: CategoryExportLineItem[],
  filters: CategoryExportFilters,
  generatedAt: string,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Items by Category");

  // Build invoice lookup
  const invoiceMap = new Map<string, CategoryExportInvoice>();
  for (const inv of invoices) {
    invoiceMap.set(inv.id, inv);
  }

  // Group line items by category
  const UNCATEGORIZED = "Uncategorized";
  const grouped = new Map<string, CategoryExportLineItem[]>();
  for (const item of lineItems) {
    const cat = item.category?.trim() || UNCATEGORIZED;
    const existing = grouped.get(cat);
    if (existing) {
      existing.push(item);
    } else {
      grouped.set(cat, [item]);
    }
  }

  // Sort categories alphabetically, "Uncategorized" last
  const sortedCategories = [...grouped.keys()].sort((a, b) => {
    if (a === UNCATEGORIZED) return 1;
    if (b === UNCATEGORIZED) return -1;
    return a.localeCompare(b);
  });

  // Sort items within each category by vendor then date
  for (const cat of sortedCategories) {
    const items = grouped.get(cat)!;
    items.sort((a, b) => {
      const invA = invoiceMap.get(a.invoice_id);
      const invB = invoiceMap.get(b.invoice_id);
      const vendorCmp = (invA?.vendor_name ?? "").localeCompare(
        invB?.vendor_name ?? "",
      );
      if (vendorCmp !== 0) return vendorCmp;
      return (invA?.invoice_date ?? "").localeCompare(
        invB?.invoice_date ?? "",
      );
    });
  }

  // --- Title row ---
  const titleRow = sheet.addRow(["Invoice Items"]);
  titleRow.getCell(1).font = { bold: true, size: 16 };

  // --- Subtitle row ---
  const subtitle = `${buildFilterSummary(filters)} | Generated: ${generatedAt}`;
  const subtitleRow = sheet.addRow([subtitle]);
  subtitleRow.getCell(1).font = { size: 10, color: { argb: "6B7280" } };

  // --- Empty separator ---
  sheet.addRow([]);

  // --- Category groups ---
  let grandTotal = 0;

  for (const category of sortedCategories) {
    const items = grouped.get(category)!;
    const itemCount = items.length;

    // Category header row (spans full width)
    const catRow = sheet.addRow([`${category} (${itemCount} items)`]);
    catRow.getCell(1).font = { bold: true, size: 11 };
    catRow.getCell(1).fill = CATEGORY_FILL;
    // Apply fill across all columns
    for (let c = 2; c <= COLUMNS.length; c++) {
      catRow.getCell(c).fill = CATEGORY_FILL;
    }

    // Column headers
    const headerRow = sheet.addRow(COLUMNS);
    headerRow.eachCell((cell) => {
      cell.font = BOLD;
      cell.fill = HEADER_FILL;
      cell.border = THIN_BORDER;
    });

    // Data rows
    let categoryTotal = 0;
    for (const item of items) {
      const inv = invoiceMap.get(item.invoice_id);
      const row = sheet.addRow([
        inv?.invoice_number ?? "",
        inv?.vendor_name ?? "",
        inv?.invoice_date ?? "",
        item.item_code ?? "",
        item.description ?? "",
        item.quantity,
        item.size ?? "",
        item.unit ?? "",
        item.unit_price,
        item.extended_price,
        item.account,
        item.sub_account,
      ]);

      // Currency formatting
      row.getCell(9).numFmt = CURRENCY_FORMAT; // Unit Price
      row.getCell(10).numFmt = CURRENCY_FORMAT; // Ext Price

      if (item.extended_price != null) {
        categoryTotal += item.extended_price;
      }
    }

    // Subtotal row
    const subtotalRow = sheet.addRow([
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "Subtotal",
      Math.round(categoryTotal * 100) / 100,
      "",
      "",
    ]);
    subtotalRow.getCell(9).font = BOLD;
    subtotalRow.getCell(10).font = BOLD;
    subtotalRow.getCell(10).numFmt = CURRENCY_FORMAT;
    subtotalRow.getCell(9).border = SUBTOTAL_BORDER;
    subtotalRow.getCell(10).border = SUBTOTAL_BORDER;

    grandTotal += categoryTotal;

    // Empty separator between categories
    sheet.addRow([]);
  }

  // --- Grand total row ---
  const grandTotalRounded = Math.round(grandTotal * 100) / 100;
  const grandRow = sheet.addRow([
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "GRAND TOTAL",
    grandTotalRounded,
    "",
    "",
  ]);
  grandRow.getCell(9).font = { bold: true, size: 12 };
  grandRow.getCell(10).font = { bold: true, size: 12 };
  grandRow.getCell(10).numFmt = CURRENCY_FORMAT;
  grandRow.getCell(9).border = GRAND_TOTAL_BORDER;
  grandRow.getCell(10).border = GRAND_TOTAL_BORDER;

  // --- Auto-width columns ---
  sheet.columns.forEach((col) => {
    let maxLen = 10;
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      const len = String(cell.value ?? "").length;
      if (len > maxLen) maxLen = len;
    });
    col.width = Math.min(maxLen + 2, 40);
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
