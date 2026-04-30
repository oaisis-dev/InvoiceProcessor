/**
 * Phase 7 — utility tests.
 *
 * slugifyLabel: handles casing, non-alnum, empty, collisions with _2 suffix.
 * computeBoundLabels: combines persisted mappings + pending bindings, case-
 *   insensitive.
 * computeUnboundForSection: respects bound set, strips null/empty, stringifies
 *   non-string values.
 */

import { describe, expect, it } from "vitest";

import {
  computeBoundLabels,
  computeUnboundForSection,
  slugifyLabel,
} from "./configure-fields-utils";

describe("slugifyLabel", () => {
  it('converts "Driver Name" -> "driver_name"', () => {
    expect(slugifyLabel("Driver Name")).toBe("driver_name");
  });

  it("lowercases and collapses non-alnum runs", () => {
    expect(slugifyLabel("P.O. #")).toBe("p_o");
    expect(slugifyLabel("VAT / Tax (USD)")).toBe("vat_tax_usd");
  });

  it('trims leading + trailing underscores ("_foo_" -> "foo")', () => {
    expect(slugifyLabel("  _Foo_  ")).toBe("foo");
  });

  it('falls back to "field" for labels with no alnum content', () => {
    expect(slugifyLabel("  —— ")).toBe("field");
    expect(slugifyLabel("")).toBe("field");
  });

  it("suffixes _2 on first collision, _3 on second", () => {
    const taken = new Set(["driver_name"]);
    expect(slugifyLabel("Driver Name", taken)).toBe("driver_name_2");
    taken.add("driver_name_2");
    expect(slugifyLabel("Driver Name", taken)).toBe("driver_name_3");
  });

  it("skips occupied suffixes", () => {
    const taken = new Set([
      "driver_name",
      "driver_name_2",
      "driver_name_3",
    ]);
    expect(slugifyLabel("Driver Name", taken)).toBe("driver_name_4");
  });

  it('treats "field" as the base slug when label is non-alnum and field is taken', () => {
    const taken = new Set(["field"]);
    expect(slugifyLabel("___", taken)).toBe("field_2");
  });
});

describe("computeBoundLabels", () => {
  it("returns empty set when nothing is bound", () => {
    expect(
      computeBoundLabels({ orgMappings: [], orgFields: [], pendingFields: [] }),
    ).toEqual(new Set());
  });

  it("collects persisted mapping match_values (lowercased)", () => {
    const out = computeBoundLabels({
      orgMappings: [
        { canonical_field_id: "f-1", match_value: "Invoice #" },
        { canonical_field_id: "f-2", match_value: "P.O. #" },
      ],
      orgFields: [
        { id: "f-1", field_key: "invoice_number" },
        { id: "f-2", field_key: "po_number" },
      ],
      pendingFields: [],
    });
    expect(out.has("invoice #")).toBe(true);
    expect(out.has("p.o. #")).toBe(true);
  });

  it("ignores mappings pointing at fields not in the provided org set", () => {
    const out = computeBoundLabels({
      orgMappings: [
        { canonical_field_id: "orphan", match_value: "Ghost" },
      ],
      orgFields: [{ id: "f-1", field_key: "invoice_number" }],
      pendingFields: [],
    });
    expect(out.size).toBe(0);
  });

  it("collects pending bindings (extracted + custom both count)", () => {
    const out = computeBoundLabels({
      orgMappings: [],
      orgFields: [],
      pendingFields: [
        {
          tempId: "t1",
          field_key: "driver_name",
          binding: { kind: "extracted", label: "Driver Name", value: "X" },
        },
        {
          tempId: "t2",
          field_key: "pallet",
          binding: { kind: "custom", label: "Pallet #" },
        },
        {
          tempId: "t3",
          field_key: "note",
          binding: null, // manual-entry; doesn't reserve any label
        },
      ],
    });
    expect(out.has("driver name")).toBe(true);
    expect(out.has("pallet #")).toBe(true);
    expect(out.size).toBe(2);
  });

  it("treats persisted + pending as a union", () => {
    const out = computeBoundLabels({
      orgMappings: [
        { canonical_field_id: "f-1", match_value: "Invoice #" },
      ],
      orgFields: [{ id: "f-1", field_key: "invoice_number" }],
      pendingFields: [
        {
          tempId: "t1",
          field_key: "driver_name",
          binding: { kind: "extracted", label: "Driver Name", value: "X" },
        },
      ],
    });
    expect(out.size).toBe(2);
    expect(out.has("invoice #")).toBe(true);
    expect(out.has("driver name")).toBe(true);
  });
});

describe("computeUnboundForSection", () => {
  const extras = [
    { section_key: "header" as const, label: "Driver Name", value: "John D." },
    { section_key: "header" as const, label: "P.O. #", value: "PO-892" },
    { section_key: "line_item" as const, label: "Route", value: "NTX-17" },
    { section_key: "line_item" as const, label: "Lot", value: "L-9" },
  ];

  it("returns [] when extras is null/undefined/empty", () => {
    expect(
      computeUnboundForSection({
        extras: null,
        boundLabelsLower: new Set(),
      }),
    ).toEqual([]);
    expect(
      computeUnboundForSection({
        extras: undefined,
        boundLabelsLower: new Set(),
      }),
    ).toEqual([]);
    expect(
      computeUnboundForSection({
        extras: [],
        boundLabelsLower: new Set(),
      }),
    ).toEqual([]);
  });

  it("drops bound labels from the result (case-insensitive)", () => {
    const out = computeUnboundForSection({
      extras,
      boundLabelsLower: new Set(["driver name"]),
    });
    const labels = out.map((u) => u.label);
    expect(labels).toContain("P.O. #");
    expect(labels).toContain("Route");
    expect(labels).not.toContain("Driver Name");
  });

  it("filters by section_key when provided", () => {
    const headerOnly = computeUnboundForSection({
      extras,
      boundLabelsLower: new Set(),
      sectionKey: "header",
    });
    expect(headerOnly.map((u) => u.label)).toEqual(["Driver Name", "P.O. #"]);

    const lineItemOnly = computeUnboundForSection({
      extras,
      boundLabelsLower: new Set(),
      sectionKey: "line_item",
    });
    expect(lineItemOnly.map((u) => u.label)).toEqual(["Route", "Lot"]);
  });

  it("preserves insertion order of the input list", () => {
    const out = computeUnboundForSection({
      extras,
      boundLabelsLower: new Set(),
    });
    expect(out.map((u) => u.label)).toEqual([
      "Driver Name",
      "P.O. #",
      "Route",
      "Lot",
    ]);
  });
});
