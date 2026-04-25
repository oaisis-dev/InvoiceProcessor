/**
 * Phase 5b — CanonicalFieldsRepository merge + alias-aggregation behaviour.
 *
 * Verifies:
 *  - system + org canonical fields merge by (section_type, field_key), org wins.
 *  - aliases are aggregated from both system AND org term mappings onto each
 *    canonical field (by canonical_field_id, via either direct ID match or
 *    source_system_field_id on the org field).
 *  - `is_ignored: true` on a mapping excludes it from the alias list.
 *  - `value_type_id` → `data_type` resolution uses the value-type lookup.
 *  - duplicate aliases collapse (case-insensitive).
 */

import { describe, expect, it, mock } from "bun:test";

import { CanonicalFieldsRepository } from "../canonical-fields-repo.js";

function makeRepo(opts: {
  sysFields?: unknown[];
  orgFields?: unknown[];
  sysMaps?: unknown[];
  orgMaps?: unknown[];
  valueTypes?: unknown[];
}): CanonicalFieldsRepository {
  const repo = new CanonicalFieldsRepository({} as any);
  // Monkey-patch the inner repos so we don't need a live Supabase.
  (repo as any).system = {
    listActive: mock(async () => opts.sysFields ?? []),
  };
  (repo as any).org = {
    listActive: mock(async () => opts.orgFields ?? []),
  };
  (repo as any).systemMappings = {
    listActive: mock(async () => opts.sysMaps ?? []),
  };
  (repo as any).orgMappings = {
    listActive: mock(async () => opts.orgMaps ?? []),
  };
  (repo as any).valueTypes = {
    listActive: mock(async () => opts.valueTypes ?? []),
  };
  return repo;
}

const STRING_TYPE = { id: "vt-string", code: "string", base_kind: "text" };
const CURRENCY_TYPE = {
  id: "vt-currency",
  code: "currency_amount",
  base_kind: "numeric",
};
const DATE_TYPE = { id: "vt-date", code: "date", base_kind: "date" };

describe("CanonicalFieldsRepository.listForOrg", () => {
  it("returns system fields alone with resolved data_type", async () => {
    const repo = makeRepo({
      sysFields: [
        {
          id: "sf-1",
          section_type: "header",
          field_key: "invoice_number",
          display_name: "Invoice Number",
          value_type_id: "vt-string",
        },
        {
          id: "sf-2",
          section_type: "summary",
          field_key: "total_amount",
          display_name: "Total",
          value_type_id: "vt-currency",
        },
      ],
      valueTypes: [STRING_TYPE, CURRENCY_TYPE],
    });
    const specs = await repo.listForOrg("org-1");

    expect(specs).toHaveLength(2);
    const byKey = Object.fromEntries(specs.map((s) => [s.field_key, s]));
    expect(byKey.invoice_number?.data_type).toBe("string");
    expect(byKey.invoice_number?.section_type).toBe("header");
    expect(byKey.total_amount?.data_type).toBe("currency_amount");
    expect(byKey.total_amount?.section_type).toBe("summary");
    expect(byKey.invoice_number?.aliases).toContain("Invoice Number");
    expect(byKey.invoice_number?.aliases).toContain("invoice_number");
  });

  it("aggregates system + org mappings as aliases on the matching field", async () => {
    const repo = makeRepo({
      sysFields: [
        {
          id: "sf-inv",
          section_type: "header",
          field_key: "invoice_number",
          display_name: "Invoice Number",
          value_type_id: "vt-string",
        },
      ],
      sysMaps: [
        {
          id: "sm-1",
          canonical_field_id: "sf-inv",
          match_value: "Invoice #",
          is_ignored: false,
        },
        {
          id: "sm-2",
          canonical_field_id: "sf-inv",
          match_value: "Bill No.",
          is_ignored: false,
        },
      ],
      orgMaps: [
        {
          id: "om-1",
          canonical_field_id: "sf-inv",
          match_value: "Reference",
          is_ignored: false,
        },
      ],
      valueTypes: [STRING_TYPE],
    });
    const specs = await repo.listForOrg("org-1");

    expect(specs).toHaveLength(1);
    expect(specs[0]!.aliases).toEqual([
      "Invoice Number",
      "invoice_number",
      "Invoice #",
      "Bill No.",
      "Reference",
    ]);
  });

  it("excludes mappings with is_ignored=true from aliases", async () => {
    const repo = makeRepo({
      sysFields: [
        {
          id: "sf-inv",
          section_type: "header",
          field_key: "invoice_number",
          display_name: "Invoice Number",
          value_type_id: "vt-string",
        },
      ],
      sysMaps: [
        {
          id: "sm-1",
          canonical_field_id: "sf-inv",
          match_value: "Invoice #",
          is_ignored: false,
        },
        {
          id: "sm-2",
          canonical_field_id: "sf-inv",
          match_value: "Hidden",
          is_ignored: true,
        },
      ],
      valueTypes: [STRING_TYPE],
    });
    const specs = await repo.listForOrg("org-1");
    expect(specs[0]!.aliases).toEqual([
      "Invoice Number",
      "invoice_number",
      "Invoice #",
    ]);
  });

  it("org field overrides system on (section,field_key) collision and inherits aliases from source_system_field_id", async () => {
    const repo = makeRepo({
      sysFields: [
        {
          id: "sf-ship",
          section_type: "summary",
          field_key: "shipping_amount",
          display_name: "Shipping",
          value_type_id: "vt-currency",
        },
      ],
      orgFields: [
        {
          id: "of-ship",
          section_type: "summary",
          field_key: "shipping_amount",
          display_name: "Shipping (org override)",
          value_type_id: "vt-currency",
          source_system_field_id: "sf-ship",
        },
      ],
      sysMaps: [
        {
          id: "sm-1",
          canonical_field_id: "sf-ship", // system mapping against system field
          match_value: "Shipping",
          is_ignored: false,
        },
      ],
      orgMaps: [
        {
          id: "om-1",
          canonical_field_id: "of-ship", // org mapping against org override
          match_value: "Freight Charge",
          is_ignored: false,
        },
      ],
      valueTypes: [CURRENCY_TYPE],
    });
    const specs = await repo.listForOrg("org-1");

    expect(specs).toHaveLength(1);
    const spec = specs[0]!;
    expect(spec.field_key).toBe("shipping_amount");
    // org display_name wins
    expect(spec.display_name).toBe("Shipping (org override)");
    // aliases from BOTH the system mapping and the org mapping end up attached
    // to the single merged slot.
    expect(spec.aliases).toContain("shipping");
    expect(spec.aliases).toContain("Freight Charge");
  });

  it("handles (section,field_key) case-insensitive merge collision", async () => {
    // System says `section_type='Header'` + `field_key='Invoice_Number'`;
    // org says `'header'` + `'invoice_number'`. They should merge.
    const repo = makeRepo({
      sysFields: [
        {
          id: "sf-inv",
          section_type: "Header",
          field_key: "Invoice_Number",
          display_name: "Invoice Number (sys)",
          value_type_id: "vt-string",
        },
      ],
      orgFields: [
        {
          id: "of-inv",
          section_type: "header",
          field_key: "invoice_number",
          display_name: "Invoice Number (org)",
          value_type_id: "vt-string",
        },
      ],
      valueTypes: [STRING_TYPE],
    });
    const specs = await repo.listForOrg("org-1");
    expect(specs).toHaveLength(1);
    expect(specs[0]!.display_name).toBe("Invoice Number (org)");
  });

  it("collapses duplicate aliases (case-insensitive) across system + org", async () => {
    const repo = makeRepo({
      sysFields: [
        {
          id: "sf-inv",
          section_type: "header",
          field_key: "invoice_number",
          display_name: "Invoice Number",
          value_type_id: "vt-string",
        },
      ],
      sysMaps: [
        {
          id: "sm-1",
          canonical_field_id: "sf-inv",
          match_value: "Invoice #",
          is_ignored: false,
        },
      ],
      orgMaps: [
        {
          id: "om-1",
          canonical_field_id: "sf-inv",
          match_value: "invoice #", // same label, different case
          is_ignored: false,
        },
        {
          id: "om-2",
          canonical_field_id: "sf-inv",
          match_value: "  Bill No.  ", // padded whitespace
          is_ignored: false,
        },
      ],
      valueTypes: [STRING_TYPE],
    });
    const specs = await repo.listForOrg("org-1");
    expect(specs[0]!.aliases).toEqual([
      "Invoice Number",
      "invoice_number",
      "Invoice #",
      "Bill No.",
    ]);
  });

  it("resolves unknown data_type codes to 'text' fallback", async () => {
    const repo = makeRepo({
      sysFields: [
        {
          id: "sf-x",
          section_type: "header",
          field_key: "weird_field",
          display_name: "Weird",
          value_type_id: "vt-json",
        },
      ],
      valueTypes: [{ id: "vt-json", code: "json", base_kind: "json" }],
    });
    const specs = await repo.listForOrg("org-1");
    expect(specs[0]!.data_type).toBe("text");
  });

  it("resolves date data_type", async () => {
    const repo = makeRepo({
      sysFields: [
        {
          id: "sf-date",
          section_type: "header",
          field_key: "invoice_date",
          display_name: "Date",
          value_type_id: "vt-date",
        },
      ],
      valueTypes: [DATE_TYPE],
    });
    const specs = await repo.listForOrg("org-1");
    expect(specs[0]!.data_type).toBe("date");
  });

  it("derives amount-less aliases for summary currency fields", async () => {
    const repo = makeRepo({
      sysFields: [
        {
          id: "sf-subtotal",
          section_type: "summary",
          field_key: "subtotal_amount",
          display_name: "Subtotal",
          value_type_id: "vt-currency",
        },
      ],
      valueTypes: [CURRENCY_TYPE],
    });

    const specs = await repo.listForOrg("org-1");
    expect(specs[0]!.aliases).toContain("Subtotal");
    expect(specs[0]!.aliases).toContain("subtotal_amount");
    expect(specs[0]!.aliases).toContain("subtotal amount");
  });
});
