import { describe, it, expect } from "vitest";
import {
  buildExportRow,
  buildExportRows,
  type SelectedExportInvoice,
} from "./build-rows";
import type { ExportColumn } from "./load-columns";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const vendorColumn: ExportColumn = {
  field_key: "vendor_name",
  display_name: "Vendor Name",
  section_type: "header",
  value_type_code: "string",
  type_metadata: {},
};

const invoiceNumberColumn: ExportColumn = {
  field_key: "invoice_number",
  display_name: "Invoice #",
  section_type: "header",
  value_type_code: "string",
  type_metadata: {},
};

const customHeaderColumn: ExportColumn = {
  field_key: "vendor_address",
  display_name: "Vendor Address",
  section_type: "header",
  value_type_code: "string",
  type_metadata: {},
};

const totalColumn: ExportColumn = {
  field_key: "total_amount",
  display_name: "Total",
  section_type: "summary",
  value_type_code: "currency_amount",
  type_metadata: {},
};

const taxColumn: ExportColumn = {
  field_key: "tax_amount",
  display_name: "Tax",
  section_type: "summary",
  value_type_code: "currency_amount",
  type_metadata: {},
};

function makeInvoice(
  overrides: Partial<SelectedExportInvoice> = {},
): SelectedExportInvoice {
  return {
    id: "inv-1",
    status: "approved",
    normalized_document: null,
    raw_extraction: null,
    vendor_name: null,
    invoice_number: null,
    invoice_date: null,
    currency: null,
    total_amount: null,
    subtotal_amount: null,
    tax_amount_total: null,
    freight_amount: null,
    shipping_amount: null,
    discount_amount: null,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Column resolution
// ---------------------------------------------------------------------------

describe("buildExportRow — native promoted column lookup", () => {
  it("reads vendor_name from the top-level invoice field", () => {
    const invoice = makeInvoice({ vendor_name: "Acme Corp" });
    const row = buildExportRow(invoice, [vendorColumn])[0]!;
    expect(row.cells[0]!.raw).toBe("Acme Corp");
    expect(row.cells[0]!.display).toBe("Acme Corp");
  });

  it("reads total_amount as a number", () => {
    const invoice = makeInvoice({ total_amount: 1234.56 });
    const row = buildExportRow(invoice, [totalColumn])[0]!;
    expect(row.cells[0]!.raw).toBe(1234.56);
  });

  it("resolves canonical tax_amount via the tax_amount_total rename", () => {
    const invoice = makeInvoice({ tax_amount_total: 42.0 });
    const row = buildExportRow(invoice, [taxColumn])[0]!;
    expect(row.cells[0]!.raw).toBe(42.0);
  });
});

describe("buildExportRow — normalized_document fallback", () => {
  it("reads from normalized_document.header for header sections", () => {
    const invoice = makeInvoice({
      normalized_document: {
        header: { vendor_address: "123 Main St" },
      },
    });
    const row = buildExportRow(invoice, [customHeaderColumn])[0]!;
    expect(row.cells[0]!.raw).toBe("123 Main St");
    expect(row.cells[0]!.display).toBe("123 Main St");
  });

  it("reads from normalized_document.summary for summary sections", () => {
    // Use a field NOT in the promoted map so we force the JSONB path.
    const customSummary: ExportColumn = {
      field_key: "service_charge",
      display_name: "Service Charge",
      section_type: "summary",
      value_type_code: "currency_amount",
      type_metadata: {},
    };
    const invoice = makeInvoice({
      normalized_document: {
        summary: { service_charge: 15.5 },
      },
    });
    const row = buildExportRow(invoice, [customSummary])[0]!;
    expect(row.cells[0]!.raw).toBe(15.5);
  });

  it("prefers native promoted column over normalized_document when both exist", () => {
    const invoice = makeInvoice({
      vendor_name: "From Native",
      normalized_document: {
        header: { vendor_name: "From JSONB" },
      },
    });
    const row = buildExportRow(invoice, [vendorColumn])[0]!;
    expect(row.cells[0]!.raw).toBe("From Native");
  });

  it("falls back to normalized_document when native column is null", () => {
    const invoice = makeInvoice({
      vendor_name: null,
      normalized_document: {
        header: { vendor_name: "From JSONB" },
      },
    });
    const row = buildExportRow(invoice, [vendorColumn])[0]!;
    expect(row.cells[0]!.raw).toBe("From JSONB");
  });
});

describe("buildExportRow — fallback to null", () => {
  it("returns null when neither source has a value", () => {
    const invoice = makeInvoice();
    const row = buildExportRow(invoice, [customHeaderColumn])[0]!;
    expect(row.cells[0]!.raw).toBeNull();
    expect(row.cells[0]!.display).toBe("");
  });

  it("returns null for fields not in the section map", () => {
    // Can't collide with a random invoice column like `status` — org
    // custom fields fall straight through to normalized_document then null.
    const statusColumn: ExportColumn = {
      field_key: "status",
      display_name: "Status",
      section_type: "header",
      value_type_code: "string",
      type_metadata: {},
    };
    const invoice = makeInvoice({ status: "approved" });
    const row = buildExportRow(invoice, [statusColumn])[0]!;
    // `status` is NOT in PROMOTED_COLUMN_MAP.header, so it does NOT leak the
    // invoice.status value. Falls through to normalized_document, then null.
    expect(row.cells[0]!.raw).toBeNull();
  });
});

describe("buildExportRow — missingExtractedData flag", () => {
  it("is true when every cell is null", () => {
    const invoice = makeInvoice();
    const row = buildExportRow(invoice, [
      vendorColumn,
      invoiceNumberColumn,
      totalColumn,
    ])[0]!;
    expect(row.cells.every((c) => c.raw === null)).toBe(true);
    expect(row.missingExtractedData).toBe(true);
  });

  it("is false when any cell has a value", () => {
    const invoice = makeInvoice({ vendor_name: "Acme" });
    const row = buildExportRow(invoice, [vendorColumn, invoiceNumberColumn])[0]!;
    expect(row.missingExtractedData).toBe(false);
  });

  it("is false for an empty column list (nothing to render → nothing missing)", () => {
    const invoice = makeInvoice();
    const row = buildExportRow(invoice, [])[0]!;
    expect(row.missingExtractedData).toBe(false);
  });
});

describe("buildExportRows", () => {
  it("maps an array of invoices to an array of rows", () => {
    const invoices = [
      makeInvoice({ id: "a", vendor_name: "Acme" }),
      makeInvoice({ id: "b", vendor_name: "Beta" }),
    ];
    const rows = buildExportRows(invoices, [vendorColumn]);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.invoiceId).toBe("a");
    expect(rows[0]!.cells[0]!.display).toBe("Acme");
    expect(rows[1]!.invoiceId).toBe("b");
    expect(rows[1]!.cells[0]!.display).toBe("Beta");
  });
});
