/**
 * Phase 0b + 3 — engine pass-through + idempotent ValueCaster.
 *
 * Covers:
 *  - Canonical values pass through unchanged (idempotent cast).
 *  - Non-canonical values (e.g. "$1,247.50") still get parsed via ValueCaster.
 *  - extra_fields preserved verbatim on both details and line_items.
 *  - FieldMapper NOT invoked on the hot path (no unresolved_labels emitted).
 *  - Output shape: {details, line_items} flat.
 *  - Projector reads flat details and promotes indexed subset.
 */

import { describe, expect, it } from "bun:test";

import { NormalizationEngine } from "../engine.js";
import type { OrgConfig, SystemConfig } from "../types.js";

const stubOrgConfig: OrgConfig = {
  fields: [
    {
      field_key: "invoice_number",
      section_type: "header",
      type_metadata: { base_kind: "text", parse_hint: {} },
    },
    {
      field_key: "total_amount",
      section_type: "summary",
      type_metadata: { base_kind: "numeric", parse_hint: { strip_symbols: true } },
    },
    {
      field_key: "subtotal_amount",
      section_type: "summary",
      type_metadata: { base_kind: "numeric", parse_hint: { strip_symbols: true } },
    },
    {
      field_key: "invoice_date",
      section_type: "header",
      type_metadata: { base_kind: "date", parse_hint: {} },
    },
    {
      field_key: "unit_price",
      section_type: "line_item",
      type_metadata: { base_kind: "numeric", parse_hint: {} },
    },
    {
      field_key: "description",
      section_type: "line_item",
      type_metadata: { base_kind: "text", parse_hint: {} },
    },
  ],
  mappings: [],
  categories: [],
  category_rules: [],
  org_settings: {},
  vendor_settings: {},
};

const stubSystemConfig: SystemConfig = {
  fields: [],
  mappings: [],
  categories: [],
  category_rules: [],
  system_settings: {},
};

describe("NormalizationEngine — canonical pass-through (Phase 0b+3)", () => {
  const engine = new NormalizationEngine();

  it("passes canonical values through unchanged (idempotent)", () => {
    const result = engine.normalize(
      {
        details: {
          invoice_number: "INV-001",
          total_amount: 1247.50, // already a number
          invoice_date: "2026-06-15", // already ISO
          extra_fields: {},
        },
        document_type: "invoice",
        is_invoice_confidence: 0.96,
      },
      [],
      stubOrgConfig,
      stubSystemConfig,
    );

    const details = result.normalized_document.details as Record<string, unknown>;
    expect(details.invoice_number).toBe("INV-001");
    expect(details.total_amount).toBe(1247.50);
    expect(details.invoice_date).toBe("2026-06-15");
    expect(result.cast_failures).toEqual([]);
  });

  it("parses non-canonical values (e.g. $-prefixed currency)", () => {
    const result = engine.normalize(
      {
        details: {
          total_amount: "$1,247.50", // not canonical — must be parsed
          extra_fields: {},
        },
      },
      [],
      stubOrgConfig,
      stubSystemConfig,
    );

    const details = result.normalized_document.details as Record<string, unknown>;
    expect(details.total_amount).toBe(1247.5);
  });

  it("preserves extra_fields verbatim on details", () => {
    const extras = { "P.O. #": "PO-2024-892", "Driver Name": "John D." };
    const result = engine.normalize(
      {
        details: { invoice_number: "INV-001", extra_fields: extras },
      },
      [],
      stubOrgConfig,
      stubSystemConfig,
    );

    const details = result.normalized_document.details as Record<string, unknown>;
    expect(details.extra_fields).toEqual(extras);
  });

  it("preserves extra_fields verbatim on each line item", () => {
    const result = engine.normalize(
      { details: { extra_fields: {} } },
      [
        {
          description: "Apron Bib",
          unit_price: 3.34,
          extra_fields: { Route: "42" },
        },
      ],
      stubOrgConfig,
      stubSystemConfig,
    );

    const lineItems = result.normalized_document.line_items as Array<
      Record<string, unknown>
    >;
    const first = lineItems[0]!;
    expect(first.description).toBe("Apron Bib");
    expect(first.unit_price).toBe(3.34);
    expect(first.extra_fields).toEqual({ Route: "42" });
  });

  it("emits empty unresolved_labels (no FieldMapper invocation)", () => {
    const result = engine.normalize(
      {
        details: {
          invoice_number: "INV-001",
          extra_fields: { "Unknown Label": "whatever" },
        },
      },
      [],
      stubOrgConfig,
      stubSystemConfig,
    );

    // Phase 3: FieldMapper removed from pipeline. Unresolved labels stay in
    // extras (not reported as separate unresolved_labels list).
    expect(result.unresolved_labels).toEqual([]);
  });

  it("outputs flat {details, line_items} shape", () => {
    const result = engine.normalize(
      { details: { invoice_number: "INV-001", extra_fields: {} } },
      [{ description: "X", extra_fields: {} }],
      stubOrgConfig,
      stubSystemConfig,
    );

    expect(Object.keys(result.normalized_document).sort()).toEqual([
      "details",
      "line_items",
    ]);
  });

  it("promotes indexed subset into promoted_columns", () => {
    const result = engine.normalize(
      {
        details: {
          vendor_name: "Acme",
          invoice_number: "INV-001",
          invoice_date: "2026-06-15",
          total_amount: 123.45,
          extra_fields: {},
        },
      },
      [],
      stubOrgConfig,
      stubSystemConfig,
    );

    expect(result.promoted_columns).toEqual({
      vendor_name: "Acme",
      invoice_number: "INV-001",
      invoice_date: "2026-06-15",
      total_amount: 123.45,
    });
  });

  it("does not promote user-added canonical fields (stay in details only)", () => {
    const result = engine.normalize(
      {
        details: {
          vendor_name: "Acme",
          driver_name: "John D.", // user-added canonical field
          extra_fields: {},
        },
      },
      [],
      stubOrgConfig,
      stubSystemConfig,
    );

    const details = result.normalized_document.details as Record<string, unknown>;
    expect(details.driver_name).toBe("John D.");
    expect(result.promoted_columns.driver_name).toBeUndefined();
    expect(result.promoted_columns.vendor_name).toBe("Acme");
  });

  it("backfills canonical subtotal_amount from extra_fields when the label is a semantic match", () => {
    const result = engine.normalize(
      {
        details: {
          total_amount: 13.59,
          extra_fields: {
            "Subtotal in USD": "$12.75",
          },
        },
      },
      [],
      stubOrgConfig,
      stubSystemConfig,
    );

    const details = result.normalized_document.details as Record<string, unknown>;
    expect(details.subtotal_amount).toBe(12.75);
    expect(details.extra_fields).toEqual({
      "Subtotal in USD": "$12.75",
    });
  });

  it("does not overwrite an existing canonical subtotal_amount with extra_fields", () => {
    const result = engine.normalize(
      {
        details: {
          subtotal_amount: 10,
          extra_fields: {
            "Subtotal in USD": "$12.75",
          },
        },
      },
      [],
      stubOrgConfig,
      stubSystemConfig,
    );

    const details = result.normalized_document.details as Record<string, unknown>;
    expect(details.subtotal_amount).toBe(10);
  });
});
