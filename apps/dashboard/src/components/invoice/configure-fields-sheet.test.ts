/**
 * Phase 6 — ConfigureFieldsSheet helpers.
 *
 * The sheet's visual bits are thin wrappers around shadcn Sheet + lists;
 * the logic worth testing is the two pure helpers that drive it:
 *   - extractUnboundLabels(invoice)
 *       sources the "Unbound in extraction" strip from
 *       normalized_document.details.extra_fields.
 *   - groupFieldsBySection(sections, fields)
 *       renders each active org_section with its matching canonical fields,
 *       matched case-insensitively on section_type. System sections stay
 *       ordered by sort_order; custom sections come after if seeded later.
 */

import { describe, expect, it } from "vitest";

import {
  extractUnboundLabels,
  groupFieldsBySection,
} from "./configure-fields-sheet";
import type { InvoiceWithLineItems } from "@/types/database";

function makeInvoice(overrides: Partial<InvoiceWithLineItems> = {}): InvoiceWithLineItems {
  return {
    id: "inv-1",
    org_id: "org-1",
    normalized_document: null,
    metadata: {},
    raw_extraction: null,
    line_items: [],
    ...overrides,
  } as unknown as InvoiceWithLineItems;
}

describe("extractUnboundLabels", () => {
  it("returns an empty list when the invoice is null", () => {
    expect(extractUnboundLabels(null)).toEqual([]);
  });

  it("returns an empty list when normalized_document is missing", () => {
    expect(extractUnboundLabels(makeInvoice())).toEqual([]);
  });

  it("returns an empty list when neither details.extra_fields nor line_items.*.extra_fields is present", () => {
    const invoice = makeInvoice({
      normalized_document: { details: { vendor_name: "Acme" } } as unknown,
    } as Partial<InvoiceWithLineItems>);
    expect(extractUnboundLabels(invoice)).toEqual([]);
  });

  it("tags details.extra_fields entries with section_key 'header'", () => {
    const invoice = makeInvoice({
      normalized_document: {
        details: {
          vendor_name: "Acme",
          extra_fields: {
            "Driver Name": "John D.",
            "P.O. #": "PO-2024-892",
          },
        },
      } as unknown,
    } as Partial<InvoiceWithLineItems>);
    const out = extractUnboundLabels(invoice);
    expect(out).toHaveLength(2);
    expect(out).toContainEqual({
      section_key: "header",
      label: "Driver Name",
      value: "John D.",
    });
    expect(out).toContainEqual({
      section_key: "header",
      label: "P.O. #",
      value: "PO-2024-892",
    });
  });

  it("tags per-line extras with section_key 'line_item' and unions across rows", () => {
    const invoice = makeInvoice({
      normalized_document: {
        line_items: [
          {
            description: "Apples",
            extra_fields: { Route: "NTX-17", Lot: "L-9" },
          },
          {
            description: "Oranges",
            // Route appears again with a different value — first occurrence
            // wins for the sample, mirroring the testsheet Field Map panel.
            extra_fields: { Route: "NTX-22", Driver: "Jane" },
          },
        ],
      } as unknown,
    } as Partial<InvoiceWithLineItems>);
    const out = extractUnboundLabels(invoice);
    expect(out).toHaveLength(3);
    expect(out).toContainEqual({
      section_key: "line_item",
      label: "Route",
      value: "NTX-17",
    });
    expect(out).toContainEqual({
      section_key: "line_item",
      label: "Lot",
      value: "L-9",
    });
    expect(out).toContainEqual({
      section_key: "line_item",
      label: "Driver",
      value: "Jane",
    });
  });

  it("merges header + line_item extras when both are present", () => {
    const invoice = makeInvoice({
      normalized_document: {
        details: { extra_fields: { "P.O. #": "PO-1" } },
        line_items: [
          { description: "X", extra_fields: { Route: "NTX-17" } },
        ],
      } as unknown,
    } as Partial<InvoiceWithLineItems>);
    const out = extractUnboundLabels(invoice);
    expect(out.map((e) => `${e.section_key}:${e.label}`)).toEqual([
      "header:P.O. #",
      "line_item:Route",
    ]);
  });

  it("drops entries whose values are null / undefined / empty string in either source", () => {
    const invoice = makeInvoice({
      normalized_document: {
        details: {
          extra_fields: {
            Kept: "value",
            NullField: null,
            EmptyField: "",
          },
        },
        line_items: [
          {
            description: "X",
            extra_fields: { LineKept: "ok", Empty: "" },
          },
        ],
      } as unknown,
    } as Partial<InvoiceWithLineItems>);
    const out = extractUnboundLabels(invoice);
    expect(out).toHaveLength(2);
    expect(out.map((e) => e.label)).toEqual(["Kept", "LineKept"]);
  });

  it("stringifies non-string values for display", () => {
    const invoice = makeInvoice({
      normalized_document: {
        details: {
          extra_fields: {
            Count: 42,
            Nested: { k: "v" },
          },
        },
      } as unknown,
    } as Partial<InvoiceWithLineItems>);
    const out = extractUnboundLabels(invoice);
    expect(out.find((e) => e.label === "Count")?.value).toBe("42");
    expect(out.find((e) => e.label === "Nested")?.value).toBe('{"k":"v"}');
  });
});

describe("groupFieldsBySection", () => {
  const system = (
    key: string,
    display_name: string,
    sort_order: number,
  ): Parameters<typeof groupFieldsBySection>[0][number] => ({
    id: `sys-${key}`,
    key,
    display_name,
    sort_order,
    is_active: true,
    is_system: true,
  });
  const custom = (
    key: string,
    display_name: string,
    sort_order: number,
  ): Parameters<typeof groupFieldsBySection>[0][number] => ({
    id: `cust-${key}`,
    key,
    display_name,
    sort_order,
    is_active: true,
    is_system: false,
  });
  const field = (
    section_type: string,
    field_key: string,
    display_name: string = field_key,
  ): Parameters<typeof groupFieldsBySection>[1][number] => ({
    id: `f-${field_key}`,
    org_id: "org-1",
    section_type,
    field_key,
    display_name,
    value_type_id: "vt-string",
    is_active: true,
  });

  it("returns one block per active section, ordered by sort_order", () => {
    const out = groupFieldsBySection(
      [
        system("line_item", "Line Items", 30),
        system("header", "Header", 10),
        system("summary", "Summary", 20),
      ],
      [],
    );
    expect(out.map((g) => g.section.key)).toEqual([
      "header",
      "summary",
      "line_item",
    ]);
  });

  it("drops inactive sections", () => {
    const out = groupFieldsBySection(
      [
        system("header", "Header", 10),
        {
          ...custom("archived", "Archived", 20),
          is_active: false,
        },
      ],
      [],
    );
    expect(out.map((g) => g.section.key)).toEqual(["header"]);
  });

  it("groups fields by section_type case-insensitively", () => {
    const out = groupFieldsBySection(
      [system("header", "Header", 10), system("summary", "Summary", 20)],
      [
        field("HEADER", "invoice_number", "Invoice Number"),
        field("header", "vendor_name", "Vendor"),
        field("summary", "total_amount", "Total"),
      ],
    );
    const header = out.find((g) => g.section.key === "header")!;
    const summary = out.find((g) => g.section.key === "summary")!;
    expect(header.fields.map((f) => f.field_key)).toEqual([
      "invoice_number",
      "vendor_name",
    ]);
    expect(summary.fields.map((f) => f.field_key)).toEqual(["total_amount"]);
  });

  it("ignores inactive fields", () => {
    const out = groupFieldsBySection(
      [system("header", "Header", 10)],
      [
        field("header", "vendor_name", "Vendor"),
        { ...field("header", "dead", "Dead"), is_active: false },
      ],
    );
    expect(out[0]!.fields).toHaveLength(1);
    expect(out[0]!.fields[0]!.field_key).toBe("vendor_name");
  });

  it("sorts fields alphabetically by display_name within each section", () => {
    const out = groupFieldsBySection(
      [system("header", "Header", 10)],
      [
        field("header", "zoo", "Zoo"),
        field("header", "alpha", "Alpha"),
        field("header", "mid", "Mid"),
      ],
    );
    expect(out[0]!.fields.map((f) => f.field_key)).toEqual([
      "alpha",
      "mid",
      "zoo",
    ]);
  });

  it("produces empty-field blocks for sections with no canonical fields yet", () => {
    const out = groupFieldsBySection(
      [custom("delivery", "Delivery", 40), system("header", "Header", 10)],
      [field("header", "vendor_name", "Vendor")],
    );
    const delivery = out.find((g) => g.section.key === "delivery")!;
    expect(delivery.fields).toEqual([]);
  });

  it("ignores fields whose section_type references an unknown section", () => {
    const out = groupFieldsBySection(
      [system("header", "Header", 10)],
      [
        field("header", "vendor_name", "Vendor"),
        field("ghost_section", "orphan", "Orphan"),
      ],
    );
    expect(out).toHaveLength(1);
    expect(out[0]!.fields.map((f) => f.field_key)).toEqual(["vendor_name"]);
  });
});
