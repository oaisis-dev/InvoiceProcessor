/**
 * Unit tests for the pure PreviewResponse → IWorkbookData transform.
 * No Univer runtime is mounted here — just shape assertions on the
 * returned snapshot object.
 */

import { describe, it, expect } from "vitest";
import {
  buildWorkbookData,
  LINE_ITEM_COLUMN_ORDER,
  type PreviewResponse,
} from "./build-workbook-data";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function fixturePreview(overrides: Partial<PreviewResponse> = {}): PreviewResponse {
  const base: PreviewResponse = {
    columns: [
      {
        field_key: "invoice_number",
        display_name: "Invoice #",
        section_type: "header",
        value_type_code: "string",
      },
      {
        field_key: "invoice_date",
        display_name: "Date",
        section_type: "header",
        value_type_code: "date",
      },
      {
        field_key: "total_amount",
        display_name: "Total",
        section_type: "summary",
        value_type_code: "currency_amount",
      },
    ],
    rows: [
      {
        invoice_id: "inv-1",
        cells: [
          { display: "INV-001", align: null },
          { display: "2026-01-15", align: null },
          { display: "$120.00", align: "right" },
        ],
        missing_extracted_data: false,
      },
      {
        invoice_id: "inv-2",
        cells: [
          { display: "INV-002", align: null },
          { display: "2026-02-03", align: null },
          { display: "$42.00", align: "right" },
        ],
        missing_extracted_data: false,
      },
    ],
    invoices: [
      { id: "inv-1", status: "approved", vendor_name: "Acme", invoice_number: "INV-001" },
      { id: "inv-2", status: "approved", vendor_name: "Globex", invoice_number: "INV-002" },
    ],
    line_items: [
      {
        invoice_id: "inv-1",
        sort_order: 0,
        item_code: "A-1",
        description: "Widget",
        quantity: 2,
        size: "12oz",
        unit: "each",
        unit_price: 5,
        extended_price: 10,
        tax_amount: 1,
        category: "Supplies",
        account: 5000,
        sub_account: 10,
      },
      {
        invoice_id: "inv-2",
        sort_order: 0,
        item_code: "B-2",
        description: "Gadget",
        quantity: 1,
        size: "lg",
        unit: "each",
        unit_price: 42,
        extended_price: 42,
        tax_amount: 0,
        category: "Hardware",
        account: 5100,
        sub_account: null,
      },
    ],
    warnings: [],
    column_source: "org",
    counts: { requested: 2, resolved: 2, missing: 0, inaccessible: 0, line_items: 2 },
  };
  return { ...base, ...overrides };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("buildWorkbookData", () => {
  it("produces two sheets when line_items is non-empty", () => {
    const wb = buildWorkbookData(fixturePreview());
    expect(wb.sheetOrder.length).toBe(2);
    const names = wb.sheetOrder.map((id) => wb.sheets[id]?.name);
    expect(names).toEqual(["Invoices", "Line Items"]);
  });

  it("produces only the Invoices sheet when line_items is empty", () => {
    const wb = buildWorkbookData(fixturePreview({ line_items: [] }));
    expect(wb.sheetOrder.length).toBe(1);
    expect(wb.sheets[wb.sheetOrder[0]!]?.name).toBe("Invoices");
  });

  it("applies currency numFmt and right alignment to currency cells", () => {
    const wb = buildWorkbookData(fixturePreview());
    const invoicesSheet = wb.sheets[wb.sheetOrder[0]!]!;
    // Currency is column 2 in the fixture (0-indexed).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cell = (invoicesSheet.cellData as any)[1][2];
    const styleId = cell.s as string;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const style = (wb.styles as any)[styleId];
    expect(style.n.pattern).toBe("$#,##0.00");
    // HorizontalAlign.RIGHT === 3
    expect(style.ht).toBe(3);
  });

  it("applies date numFmt to date cells", () => {
    const wb = buildWorkbookData(fixturePreview());
    const invoicesSheet = wb.sheets[wb.sheetOrder[0]!]!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cell = (invoicesSheet.cellData as any)[1][1];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const style = (wb.styles as any)[cell.s];
    expect(style.n.pattern).toBe("yyyy-mm-dd");
  });

  it("text cells have no numFmt and left alignment", () => {
    const wb = buildWorkbookData(fixturePreview());
    const invoicesSheet = wb.sheets[wb.sheetOrder[0]!]!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cell = (invoicesSheet.cellData as any)[1][0];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const style = (wb.styles as any)[cell.s];
    expect(style.n).toBeUndefined();
    // HorizontalAlign.LEFT === 1
    expect(style.ht).toBe(1);
  });

  it("freezes the header row (ySplit = 1) on both sheets", () => {
    const wb = buildWorkbookData(fixturePreview());
    for (const id of wb.sheetOrder) {
      const sheet = wb.sheets[id]!;
      expect(sheet.freeze?.ySplit).toBe(1);
      expect(sheet.freeze?.xSplit).toBe(0);
    }
  });

  it("marks header row 0 as bold via a shared header style", () => {
    const wb = buildWorkbookData(fixturePreview());
    const invoicesSheet = wb.sheets[wb.sheetOrder[0]!]!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const headerCell = (invoicesSheet.cellData as any)[0][0];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const headerStyle = (wb.styles as any)[headerCell.s];
    // BooleanNumber.TRUE === 1
    expect(headerStyle.bl).toBe(1);
    expect(headerStyle.bg?.rgb).toBe("#F1F3F4");
  });

  it("Line Items sheet columns are in the exact locked order", () => {
    const wb = buildWorkbookData(fixturePreview());
    const lineItemsSheet = wb.sheets[wb.sheetOrder[1]!]!;
    const columnCount = LINE_ITEM_COLUMN_ORDER.length;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const headerRow = (lineItemsSheet.cellData as any)[0];
    const headers: string[] = [];
    for (let c = 0; c < columnCount; c++) {
      headers.push(headerRow[c].v);
    }
    expect(headers).toEqual([
      "Invoice #",
      "Item Code",
      "Description",
      "Qty",
      "Size",
      "Unit",
      "Unit Price",
      "Extended Price",
      "Tax",
      "Category",
      "Account",
      "Sub Account",
    ]);
  });

  it("Size column sits at index 4 on the Line Items sheet", () => {
    const wb = buildWorkbookData(fixturePreview());
    const lineItemsSheet = wb.sheets[wb.sheetOrder[1]!]!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const headerRow = (lineItemsSheet.cellData as any)[0];
    expect(headerRow[4].v).toBe("Size");
    expect(LINE_ITEM_COLUMN_ORDER[4]).toBe("Size");
  });
});
