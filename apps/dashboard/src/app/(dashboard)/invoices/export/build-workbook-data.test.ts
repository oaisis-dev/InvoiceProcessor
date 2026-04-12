/**
 * Unit tests for the pure PreviewResponse → IWorkbookData transform.
 * No Univer runtime is mounted here — just shape assertions on the
 * returned snapshot object.
 *
 * Styles are inlined on each cell's `s` field as plain objects (not string
 * lookups into a workbook-level styles map) — see the comment at the top
 * of build-workbook-data.ts for why.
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getCell(wb: any, sheetIdx: number, row: number, col: number): any {
  const sheet = wb.sheets[wb.sheetOrder[sheetIdx]];
  return sheet.cellData[row][col];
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

  it("does NOT set a workbook-level styles map (inline styles only)", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const wb = buildWorkbookData(fixturePreview()) as any;
    // styles is either undefined or an empty object — it MUST NOT contain
    // arbitrary string style IDs, because that's what caused Univer 0.20 to
    // recurse itself into a stack overflow.
    if (wb.styles) {
      expect(Object.keys(wb.styles).length).toBe(0);
    }
  });

  it("applies currency numFmt and right alignment to currency cells", () => {
    const wb = buildWorkbookData(fixturePreview());
    // Currency is column 2 in the fixture (0-indexed), row 1 (first data row).
    const cell = getCell(wb, 0, 1, 2);
    expect(cell.s.n.pattern).toBe("$#,##0.00");
    // HorizontalAlign.RIGHT === 3
    expect(cell.s.ht).toBe(3);
  });

  it("applies date numFmt to date cells", () => {
    const wb = buildWorkbookData(fixturePreview());
    const cell = getCell(wb, 0, 1, 1);
    expect(cell.s.n.pattern).toBe("yyyy-mm-dd");
  });

  it("text cells have no numFmt and left alignment", () => {
    const wb = buildWorkbookData(fixturePreview());
    const cell = getCell(wb, 0, 1, 0);
    expect(cell.s.n).toBeUndefined();
    // HorizontalAlign.LEFT === 1
    expect(cell.s.ht).toBe(1);
  });

  it("freezes the header row (ySplit = 1) on both sheets", () => {
    const wb = buildWorkbookData(fixturePreview());
    for (const id of wb.sheetOrder) {
      const sheet = wb.sheets[id]!;
      expect(sheet.freeze?.ySplit).toBe(1);
      expect(sheet.freeze?.xSplit).toBe(0);
    }
  });

  it("marks header row 0 as bold with a filled background", () => {
    const wb = buildWorkbookData(fixturePreview());
    const headerCell = getCell(wb, 0, 0, 0);
    // BooleanNumber.TRUE === 1
    expect(headerCell.s.bl).toBe(1);
    expect(headerCell.s.bg?.rgb).toBe("#F1F3F4");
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

  it("writes em-dash for empty invoice cells instead of leaving v undefined", () => {
    const wb = buildWorkbookData(
      fixturePreview({
        rows: [
          {
            invoice_id: "inv-1",
            cells: [
              { display: "", align: null },
              { display: "2026-01-15", align: null },
              { display: "", align: "right" },
            ],
            missing_extracted_data: true,
          },
        ],
      }),
    );
    const emptyCell = getCell(wb, 0, 1, 0);
    expect(emptyCell.v).toBe("\u2014");
    // Non-empty cell still has its value
    const dateCell = getCell(wb, 0, 1, 1);
    expect(dateCell.v).toBe("2026-01-15");
  });

  it("writes em-dash for null line-item cells", () => {
    const wb = buildWorkbookData(
      fixturePreview({
        line_items: [
          {
            invoice_id: "inv-1",
            sort_order: 0,
            item_code: null,
            description: "Widget",
            quantity: 2,
            size: null,
            unit: null,
            unit_price: 5,
            extended_price: 10,
            tax_amount: null,
            category: null,
            account: null,
            sub_account: null,
          },
        ],
      }),
    );
    // item_code is col 1 (null) -> em-dash
    const itemCodeCell = getCell(wb, 1, 1, 1);
    expect(itemCodeCell.v).toBe("\u2014");
    // description is col 2 (non-null) -> keeps value
    const descCell = getCell(wb, 1, 1, 2);
    expect(descCell.v).toBe("Widget");
  });

  it("auto-sizes columns using the updated formula (8px/char + 32px pad)", () => {
    const wb = buildWorkbookData(fixturePreview());
    const sheet = wb.sheets[wb.sheetOrder[0]!]!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const columnData = (sheet as any).columnData as Record<number, { w: number }>;
    // Column 0 header is "Invoice #" (9 chars), longest cell is "INV-001" (7 chars)
    // max(9, 7) = 9, width = 9 * 8 + 32 = 104, clamped [80, 300] = 104
    expect(columnData[0].w).toBe(104);
    // All widths should be >= 80 and <= 300
    for (const key of Object.keys(columnData)) {
      const w = columnData[Number(key)].w;
      expect(w).toBeGreaterThanOrEqual(80);
      expect(w).toBeLessThanOrEqual(300);
    }
  });
});
