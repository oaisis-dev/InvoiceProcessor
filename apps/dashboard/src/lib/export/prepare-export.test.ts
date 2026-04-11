import { describe, it, expect } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthContext } from "@/lib/auth/authz";
import { prepareExportData, MAX_SELECTED } from "./prepare-export";

// ---------------------------------------------------------------------------
// Supabase mock — a tiny chain-proxy that dispatches per-table
// ---------------------------------------------------------------------------

type TableResponse = { data: unknown; error: { message: string } | null };
type TableHandler = () => TableResponse;

/**
 * Build a minimal SupabaseClient double. Each table gets a handler that
 * returns `{ data, error }` regardless of the filter chain — the queries
 * in prepare-export.ts always end in `.in()` / `.order()` and await the
 * resulting thenable.
 */
function makeSupabase(tables: Record<string, TableHandler>): SupabaseClient {
  function builder(handler: TableHandler) {
    const chain: Record<string, unknown> = {};
    // Every chain method is a no-op that returns the same builder.
    const passthrough = () => chain;
    for (const m of ["select", "eq", "in", "order", "gte", "lte", "or"]) {
      chain[m] = passthrough;
    }
    // Make the chain awaitable — returning a fresh response per await.
    chain.then = (onFulfilled: (v: TableResponse) => unknown) =>
      Promise.resolve(handler()).then(onFulfilled);
    return chain;
  }

  return {
    from: (table: string) => {
      const handler = tables[table];
      if (!handler) {
        throw new Error(`No mock handler for table '${table}'`);
      }
      return builder(handler);
    },
  } as unknown as SupabaseClient;
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeContext(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    clerkUserId: "clerk-1",
    appUserId: "user-1",
    orgId: "org-1",
    role: "admin",
    locationId: null,
    supabase: {} as SupabaseClient,
    ...overrides,
  };
}

const ORG_COLUMN_FIXTURES = [
  {
    field_key: "vendor_name",
    display_name: "Vendor Name",
    section_type: "header",
    type_metadata: {},
    sort_order: 10,
    canonical_value_types: { code: "string" },
  },
  {
    field_key: "total_amount",
    display_name: "Total",
    section_type: "summary",
    type_metadata: {},
    sort_order: 20,
    canonical_value_types: { code: "currency_amount" },
  },
];

const INVOICE_ROW_FIXTURE = {
  id: "inv-1",
  status: "approved",
  location_id: null,
  normalized_document: {},
  vendor_name: "Acme",
  invoice_number: "INV-001",
  invoice_date: "2026-01-15",
  currency: "USD",
  total_amount: 123.45,
  subtotal_amount: null,
  tax_amount_total: null,
  freight_amount: null,
  shipping_amount: null,
  discount_amount: null,
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("prepareExportData — empty selection", () => {
  it("emits EMPTY_SELECTION and returns empty rows when ids is []", async () => {
    const supabase = makeSupabase({
      org_canonical_fields: () => ({
        data: ORG_COLUMN_FIXTURES,
        error: null,
      }),
    });
    const payload = await prepareExportData(supabase, makeContext(), {
      ids: [],
    });
    expect(payload.invoices).toEqual([]);
    expect(payload.rows).toEqual([]);
    expect(payload.lineItems).toEqual([]);
    expect(payload.warnings.some((w) => w.code === "EMPTY_SELECTION")).toBe(
      true,
    );
    // Columns still come back so the preview can render a header scaffold.
    expect(payload.columns.length).toBeGreaterThan(0);
  });

  it("emits EMPTY_SELECTION for non-array / bogus ids input", async () => {
    const supabase = makeSupabase({
      org_canonical_fields: () => ({
        data: ORG_COLUMN_FIXTURES,
        error: null,
      }),
    });
    const payload = await prepareExportData(supabase, makeContext(), {
      ids: "not an array" as unknown,
    });
    expect(payload.warnings.some((w) => w.code === "EMPTY_SELECTION")).toBe(
      true,
    );
  });
});

describe("prepareExportData — truncation at MAX_SELECTED", () => {
  it("emits TRUNCATED when more than MAX_SELECTED ids are passed", async () => {
    const ids = Array.from({ length: MAX_SELECTED + 50 }, (_, i) => `inv-${i}`);
    const supabase = makeSupabase({
      invoices: () => ({ data: [], error: null }),
      org_canonical_fields: () => ({
        data: ORG_COLUMN_FIXTURES,
        error: null,
      }),
      invoice_line_items: () => ({ data: [], error: null }),
    });
    const payload = await prepareExportData(supabase, makeContext(), { ids });
    const truncated = payload.warnings.find((w) => w.code === "TRUNCATED");
    expect(truncated).toBeDefined();
    expect(truncated!.details?.requested_count).toBe(MAX_SELECTED + 50);
    expect(truncated!.details?.limit).toBe(MAX_SELECTED);
    expect(payload.requestedIds.length).toBe(MAX_SELECTED);
  });
});

describe("prepareExportData — missing invoices", () => {
  it("emits MISSING_INVOICES when requested ids don't come back", async () => {
    const supabase = makeSupabase({
      invoices: () => ({ data: [INVOICE_ROW_FIXTURE], error: null }),
      org_canonical_fields: () => ({
        data: ORG_COLUMN_FIXTURES,
        error: null,
      }),
      invoice_line_items: () => ({ data: [], error: null }),
    });
    const payload = await prepareExportData(supabase, makeContext(), {
      ids: ["inv-1", "inv-missing-a", "inv-missing-b"],
    });
    expect(payload.missingIds).toEqual(["inv-missing-a", "inv-missing-b"]);
    const warning = payload.warnings.find((w) => w.code === "MISSING_INVOICES");
    expect(warning).toBeDefined();
    expect(warning!.details?.count).toBe(2);
  });
});

describe("prepareExportData — location scoping", () => {
  it("filters out invoices outside a non-admin user's location", async () => {
    const rows = [
      { ...INVOICE_ROW_FIXTURE, id: "inv-a", location_id: "loc-1" },
      { ...INVOICE_ROW_FIXTURE, id: "inv-b", location_id: "loc-2" },
      { ...INVOICE_ROW_FIXTURE, id: "inv-c", location_id: null },
    ];
    const supabase = makeSupabase({
      invoices: () => ({ data: rows, error: null }),
      org_canonical_fields: () => ({
        data: ORG_COLUMN_FIXTURES,
        error: null,
      }),
      invoice_line_items: () => ({ data: [], error: null }),
    });
    const payload = await prepareExportData(
      supabase,
      makeContext({ role: "manager", locationId: "loc-1" }),
      { ids: ["inv-a", "inv-b", "inv-c"] },
    );
    const resolvedIds = payload.invoices.map((i) => i.id);
    // loc-1 matches, loc-null matches (shared), loc-2 excluded.
    expect(resolvedIds).toContain("inv-a");
    expect(resolvedIds).toContain("inv-c");
    expect(resolvedIds).not.toContain("inv-b");
    const warning = payload.warnings.find(
      (w) => w.code === "INACCESSIBLE_INVOICES",
    );
    expect(warning).toBeDefined();
    expect(warning!.details?.count).toBe(1);
  });

  it("admins see everything regardless of location", async () => {
    const rows = [
      { ...INVOICE_ROW_FIXTURE, id: "inv-a", location_id: "loc-1" },
      { ...INVOICE_ROW_FIXTURE, id: "inv-b", location_id: "loc-99" },
    ];
    const supabase = makeSupabase({
      invoices: () => ({ data: rows, error: null }),
      org_canonical_fields: () => ({
        data: ORG_COLUMN_FIXTURES,
        error: null,
      }),
      invoice_line_items: () => ({ data: [], error: null }),
    });
    const payload = await prepareExportData(
      supabase,
      makeContext({ role: "admin", locationId: "loc-1" }),
      { ids: ["inv-a", "inv-b"] },
    );
    expect(payload.invoices).toHaveLength(2);
    expect(
      payload.warnings.some((w) => w.code === "INACCESSIBLE_INVOICES"),
    ).toBe(false);
  });
});

describe("prepareExportData — NO_CANONICAL_FIELDS fallback", () => {
  it("emits NO_CANONICAL_FIELDS when columns come from system templates", async () => {
    const systemColumns = [
      {
        field_key: "vendor_name",
        display_name: "Vendor Name",
        section_type: "header",
        type_metadata: {},
        sort_order: 10,
        canonical_value_types: { code: "string" },
      },
    ];
    const supabase = makeSupabase({
      invoices: () => ({ data: [INVOICE_ROW_FIXTURE], error: null }),
      org_canonical_fields: () => ({ data: [], error: null }),
      system_canonical_fields: () => ({ data: systemColumns, error: null }),
      invoice_line_items: () => ({ data: [], error: null }),
    });
    const payload = await prepareExportData(supabase, makeContext(), {
      ids: ["inv-1"],
    });
    expect(payload.columnSource).toBe("system");
    const warning = payload.warnings.find(
      (w) => w.code === "NO_CANONICAL_FIELDS",
    );
    expect(warning).toBeDefined();
    expect(warning!.details?.source).toBe("system");
  });

  it("emits NO_CANONICAL_FIELDS with source=default when both tables are empty", async () => {
    const supabase = makeSupabase({
      invoices: () => ({ data: [INVOICE_ROW_FIXTURE], error: null }),
      org_canonical_fields: () => ({ data: [], error: null }),
      system_canonical_fields: () => ({ data: [], error: null }),
      invoice_line_items: () => ({ data: [], error: null }),
    });
    const payload = await prepareExportData(supabase, makeContext(), {
      ids: ["inv-1"],
    });
    expect(payload.columnSource).toBe("default");
    const warning = payload.warnings.find(
      (w) => w.code === "NO_CANONICAL_FIELDS",
    );
    expect(warning).toBeDefined();
    expect(warning!.details?.source).toBe("default");
    // The default column set still renders (not empty).
    expect(payload.columns.length).toBeGreaterThan(0);
  });

  it("does NOT emit NO_CANONICAL_FIELDS when org columns exist", async () => {
    const supabase = makeSupabase({
      invoices: () => ({ data: [INVOICE_ROW_FIXTURE], error: null }),
      org_canonical_fields: () => ({
        data: ORG_COLUMN_FIXTURES,
        error: null,
      }),
      invoice_line_items: () => ({ data: [], error: null }),
    });
    const payload = await prepareExportData(supabase, makeContext(), {
      ids: ["inv-1"],
    });
    expect(payload.columnSource).toBe("org");
    expect(
      payload.warnings.some((w) => w.code === "NO_CANONICAL_FIELDS"),
    ).toBe(false);
  });
});
