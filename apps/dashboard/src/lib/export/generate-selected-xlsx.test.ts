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
    raw_extraction: null,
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
  const rows = invoices.flatMap((inv) => buildExportRow(inv, COLUMNS));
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
  it("includes an 'Invoices' sheet", async () => {
    const wb = await generate();
    expect(wb.getWorksheet("Invoices")).toBeDefined();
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
});
