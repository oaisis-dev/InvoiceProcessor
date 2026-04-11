import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { generateSelectedInvoicesXlsx } from "./generate-selected-xlsx";
import {
  buildExportRow,
  type ExportLineItem,
  type SelectedExportInvoice,
} from "./build-rows";
import type { ExportColumn } from "./load-columns";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function loadWorkbook(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  return wb;
}

function makeInvoice(
  overrides: Partial<SelectedExportInvoice> = {},
): SelectedExportInvoice {
  return {
    id: "inv-1",
    status: "approved",
    normalized_document: null,
    vendor_name: "Acme Corp",
    invoice_number: "INV-001",
    invoice_date: "2026-01-15",
    currency: "USD",
    total_amount: 1234.56,
    subtotal_amount: null,
    tax_amount_total: null,
    freight_amount: null,
    shipping_amount: null,
    discount_amount: null,
    ...overrides,
  };
}

const COLUMNS: ExportColumn[] = [
  {
    field_key: "vendor_name",
    display_name: "Vendor Name",
    section_type: "header",
    value_type_code: "string",
    type_metadata: {},
  },
  {
    field_key: "invoice_date",
    display_name: "Invoice Date",
    section_type: "header",
    value_type_code: "date",
    type_metadata: {},
  },
  {
    field_key: "total_amount",
    display_name: "Total",
    section_type: "summary",
    value_type_code: "currency_amount",
    type_metadata: {},
  },
];

const SAMPLE_LINE_ITEMS: ExportLineItem[] = [
  {
    invoice_id: "inv-1",
    sort_order: 1,
    item_code: "ABC",
    description: "Widget",
    quantity: 10,
    size: "Large",
    unit: "EA",
    unit_price: 100,
    extended_price: 1000,
    tax_amount: 80,
    category: "Supplies",
    account: 5000,
    sub_account: 10,
  },
  {
    invoice_id: "inv-1",
    sort_order: 2,
    item_code: null,
    description: "Service fee",
    quantity: 1,
    size: null,
    unit: null,
    unit_price: 234.56,
    extended_price: 234.56,
    tax_amount: null,
    category: null,
    account: null,
    sub_account: null,
  },
];

async function generate(
  options: {
    invoices?: SelectedExportInvoice[];
    lineItems?: ExportLineItem[];
  } = {},
) {
  const invoices = options.invoices ?? [makeInvoice()];
  const rows = invoices.map((inv) => buildExportRow(inv, COLUMNS));
  const buffer = await generateSelectedInvoicesXlsx(COLUMNS, rows, {
    invoices,
    lineItems: options.lineItems ?? [],
  });
  return loadWorkbook(buffer);
}

// ---------------------------------------------------------------------------
// Sheet structure
// ---------------------------------------------------------------------------

describe("generateSelectedInvoicesXlsx — sheets", () => {
  it("includes an 'Invoices' sheet and a 'Line Items' sheet when line items are present", async () => {
    const wb = await generate({ lineItems: SAMPLE_LINE_ITEMS });
    expect(wb.getWorksheet("Invoices")).toBeDefined();
    expect(wb.getWorksheet("Line Items")).toBeDefined();
  });

  it("omits the 'Line Items' sheet when lineItems is empty", async () => {
    const wb = await generate({ lineItems: [] });
    expect(wb.getWorksheet("Invoices")).toBeDefined();
    expect(wb.getWorksheet("Line Items")).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Invoices sheet styling
// ---------------------------------------------------------------------------

describe("generateSelectedInvoicesXlsx — Invoices sheet", () => {
  it("bolds + fills the header row", async () => {
    const wb = await generate();
    const sheet = wb.getWorksheet("Invoices")!;
    const headerRow = sheet.getRow(1);
    headerRow.eachCell((cell) => {
      expect(cell.font?.bold).toBe(true);
      expect((cell.fill as ExcelJS.FillPattern).fgColor?.argb).toBe("F3F4F6");
    });
  });

  it("freezes the header row", async () => {
    const wb = await generate();
    const sheet = wb.getWorksheet("Invoices")!;
    expect(sheet.views?.[0]?.state).toBe("frozen");
    expect(sheet.views?.[0]?.ySplit).toBe(1);
  });

  it("applies a currency numFmt to the total column", async () => {
    const wb = await generate();
    const sheet = wb.getWorksheet("Invoices")!;
    // Row 2, column 3 (1-indexed): total_amount
    const totalCell = sheet.getCell(2, 3);
    expect(totalCell.numFmt).toBe("$#,##0.00");
    expect(totalCell.value).toBe(1234.56);
  });

  it("writes dates as JS Date objects with a date numFmt", async () => {
    const wb = await generate();
    const sheet = wb.getWorksheet("Invoices")!;
    const dateCell = sheet.getCell(2, 2);
    expect(dateCell.value).toBeInstanceOf(Date);
    expect(dateCell.numFmt).toBe("yyyy-mm-dd");
  });
});

// ---------------------------------------------------------------------------
// Line Items sheet
// ---------------------------------------------------------------------------

describe("generateSelectedInvoicesXlsx — Line Items sheet", () => {
  it("has the expected header columns in the expected order", async () => {
    const wb = await generate({ lineItems: SAMPLE_LINE_ITEMS });
    const sheet = wb.getWorksheet("Line Items")!;
    const headerRow = sheet.getRow(1);
    expect(headerRow.getCell(1).value).toBe("Invoice #");
    expect(headerRow.getCell(2).value).toBe("Item Code");
    expect(headerRow.getCell(3).value).toBe("Description");
    expect(headerRow.getCell(4).value).toBe("Qty");
    expect(headerRow.getCell(5).value).toBe("Size");
    expect(headerRow.getCell(6).value).toBe("Unit");
    expect(headerRow.getCell(7).value).toBe("Unit Price");
    expect(headerRow.getCell(8).value).toBe("Extended Price");
    expect(headerRow.getCell(9).value).toBe("Tax");
    expect(headerRow.getCell(10).value).toBe("Category");
    expect(headerRow.getCell(11).value).toBe("Account");
    expect(headerRow.getCell(12).value).toBe("Sub Account");
  });

  it("bolds + freezes the Line Items header", async () => {
    const wb = await generate({ lineItems: SAMPLE_LINE_ITEMS });
    const sheet = wb.getWorksheet("Line Items")!;
    const headerRow = sheet.getRow(1);
    headerRow.eachCell((cell) => {
      expect(cell.font?.bold).toBe(true);
      expect((cell.fill as ExcelJS.FillPattern).fgColor?.argb).toBe("F3F4F6");
    });
    expect(sheet.views?.[0]?.state).toBe("frozen");
    expect(sheet.views?.[0]?.ySplit).toBe(1);
  });

  it("fills Invoice # from the parent invoice_number", async () => {
    const wb = await generate({ lineItems: SAMPLE_LINE_ITEMS });
    const sheet = wb.getWorksheet("Line Items")!;
    expect(sheet.getCell(2, 1).value).toBe("INV-001");
    expect(sheet.getCell(3, 1).value).toBe("INV-001");
  });

  it("writes currency cells with $ numFmt and right alignment", async () => {
    const wb = await generate({ lineItems: SAMPLE_LINE_ITEMS });
    const sheet = wb.getWorksheet("Line Items")!;
    // Column 7 = Unit Price (after inserting Size between Qty and Unit).
    const unitPriceCell = sheet.getCell(2, 7);
    expect(unitPriceCell.value).toBe(100);
    expect(unitPriceCell.numFmt).toBe("$#,##0.00");
    expect(unitPriceCell.alignment?.horizontal).toBe("right");
  });
});

// ---------------------------------------------------------------------------
// Formula-injection guard end-to-end
// ---------------------------------------------------------------------------

describe("generateSelectedInvoicesXlsx — formula-injection guard", () => {
  it("prefixes vendor_name starting with '=' with an apostrophe", async () => {
    const invoice = makeInvoice({ vendor_name: "=HYPERLINK(1)" });
    const wb = await generate({ invoices: [invoice] });
    const sheet = wb.getWorksheet("Invoices")!;
    const vendorCell = sheet.getCell(2, 1);
    expect(vendorCell.value).toBe("'=HYPERLINK(1)");
  });

  it("passes through on the Line Items sheet too", async () => {
    const items: ExportLineItem[] = [
      {
        ...SAMPLE_LINE_ITEMS[0]!,
        description: "@malicious",
      },
    ];
    const wb = await generate({ lineItems: items });
    const sheet = wb.getWorksheet("Line Items")!;
    // Row 2, column 3 = Description
    expect(sheet.getCell(2, 3).value).toBe("'@malicious");
  });
});
