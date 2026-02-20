import ExcelJS from "exceljs";

interface InvoiceData {
  vendor_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  total_amount: number | null;
}

interface LineItemData {
  sort_order: number;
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

const CURRENCY_FORMAT = '$#,##0.00';
const BOLD: Partial<ExcelJS.Font> = { bold: true };
const HEADER_FILL: ExcelJS.FillPattern = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "F3F4F6" },
};
const THIN_BORDER: Partial<ExcelJS.Borders> = {
  bottom: { style: "thin", color: { argb: "D1D5DB" } },
};

export async function generateInvoiceXlsx(
  invoice: InvoiceData,
  lineItems: LineItemData[],
  destination: string,
  exportedAt: string,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Invoice");

  // --- Header section (rows 1-6) ---
  const headerRows: [string, string | number | null][] = [
    ["Vendor", invoice.vendor_name],
    ["Invoice #", invoice.invoice_number],
    ["Invoice Date", invoice.invoice_date],
    ["Total Amount", invoice.total_amount],
    ["Exported At", exportedAt],
    ["Destination", destination],
  ];

  for (const [label, value] of headerRows) {
    const row = sheet.addRow([label, value ?? ""]);
    row.getCell(1).font = BOLD;
    if (typeof value === "number") {
      row.getCell(2).numFmt = CURRENCY_FORMAT;
    }
  }

  // Row 7: empty separator
  sheet.addRow([]);

  // --- Line items table ---
  const columns = [
    "#", "Item Code", "Description", "Qty", "Size", "Unit",
    "Unit Price", "Extended Price", "Category", "Account", "Sub Account",
  ];

  const headerRow = sheet.addRow(columns);
  headerRow.eachCell((cell) => {
    cell.font = BOLD;
    cell.fill = HEADER_FILL;
    cell.border = THIN_BORDER;
  });

  for (const item of lineItems) {
    const row = sheet.addRow([
      item.sort_order,
      item.item_code ?? "",
      item.description ?? "",
      item.quantity,
      item.size ?? "",
      item.unit ?? "",
      item.unit_price,
      item.extended_price,
      item.category ?? "",
      item.account,
      item.sub_account,
    ]);

    // Currency formatting for price columns
    row.getCell(7).numFmt = CURRENCY_FORMAT;  // Unit Price
    row.getCell(8).numFmt = CURRENCY_FORMAT;  // Extended Price
  }

  // Auto-width columns based on content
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
