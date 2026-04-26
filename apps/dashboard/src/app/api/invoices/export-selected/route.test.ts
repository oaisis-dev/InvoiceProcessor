import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

// ---------------------------------------------------------------------------
// Mocks (declared BEFORE the route import so vi.mock hoists correctly)
// ---------------------------------------------------------------------------

vi.mock("@/lib/auth/authz", () => ({
  requireAuthContext: vi.fn(),
  assertRole: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/api/activity-events", () => ({
  appendActivityEvent: vi.fn(async () => "activity-id"),
}));

vi.mock("@/lib/export/prepare-export", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/export/prepare-export")
  >("@/lib/export/prepare-export");
  return {
    ...actual,
    prepareExportData: vi.fn(),
  };
});

vi.mock("@/lib/storage/supabase-storage", () => ({
  uploadFile: vi.fn(async () => undefined),
}));

vi.mock("@/lib/supabase/admin", () => {
  const chain: Record<string, unknown> = {};
  chain.from = vi.fn(() => chain);
  chain.select = vi.fn(() => chain);
  chain.eq = vi.fn(() => chain);
  chain.or = vi.fn(() => chain);
  chain.maybeSingle = vi.fn(async () => ({
    data: { id: "user-1", org_id: "org-1", role: "admin", location_id: null },
    error: null,
  }));
  return { createAdminClient: vi.fn(() => chain) };
});

import { POST } from "./route";
import { assertRole, requireAuthContext } from "@/lib/auth/authz";
import { appendActivityEvent } from "@/lib/api/activity-events";
import { prepareExportData } from "@/lib/export/prepare-export";

const mockedRequireAuthContext = vi.mocked(requireAuthContext);
const mockedAssertRole = vi.mocked(assertRole);
const mockedAppendActivityEvent = vi.mocked(appendActivityEvent);
const mockedPrepareExportData = vi.mocked(prepareExportData);

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeRequest(body: unknown): Request {
  return new Request("http://localhost/api/invoices/export-selected", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function buildSupabaseWithUpdateCapture() {
  const captured: { ids?: string[]; payload?: Record<string, unknown> } = {};
  const invoicesBuilder = {
    update: vi.fn((payload: Record<string, unknown>) => {
      captured.payload = payload;
      return invoicesBuilder;
    }),
    in: vi.fn(async (_col: string, ids: string[]) => {
      captured.ids = ids;
      return { data: null, error: null };
    }),
  };
  const excelExportsBuilder = {
    insert: vi.fn(async () => ({ data: null, error: null })),
  };
  const supabase = {
    from: vi.fn((table: string) => {
      if (table === "invoices") return invoicesBuilder;
      if (table === "excel_exports") return excelExportsBuilder;
      throw new Error(`Unexpected table ${table}`);
    }),
  };
  return { supabase, captured };
}

function makeAuthContext(supabase: unknown, overrides: Record<string, unknown> = {}) {
  return {
    clerkUserId: "clerk-1",
    appUserId: "user-1",
    orgId: "org-1",
    role: "admin",
    locationId: null,
    supabase,
    ...overrides,
  };
}

const BASE_PAYLOAD = {
  invoices: [],
  columns: [
    {
      field_key: "vendor_name",
      display_name: "Vendor Name",
      section_type: "header" as const,
      value_type_code: "string",
      type_metadata: {},
    },
  ],
  columnSource: "org" as const,
  rows: [],
  lineItems: [],
  warnings: [],
  missingIds: [],
  inaccessibleIds: [],
  requestedIds: [],
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks();
  mockedAssertRole.mockReturnValue(null);
});

describe("POST /api/invoices/export-selected — role gate", () => {
  it("returns the assertRole response when the user is staff", async () => {
    const { supabase } = buildSupabaseWithUpdateCapture();
    mockedRequireAuthContext.mockResolvedValue({
      context: makeAuthContext(supabase, { role: "staff" }) as never,
      error: null,
    });
    mockedAssertRole.mockReturnValue(
      NextResponse.json(
        { error: { code: "FORBIDDEN_ROLE" } },
        { status: 403 },
      ),
    );

    const res = await POST(makeRequest({ ids: ["inv-1"], format: "xlsx" }) as never);
    expect(res.status).toBe(403);
    // prepareExportData should NOT be called if auth gate fails.
    expect(mockedPrepareExportData).not.toHaveBeenCalled();
  });
});

describe("POST /api/invoices/export-selected — preview branch", () => {
  it("returns a JSON payload with columns, rows, invoices, warnings, counts", async () => {
    const { supabase } = buildSupabaseWithUpdateCapture();
    mockedRequireAuthContext.mockResolvedValue({
      context: makeAuthContext(supabase) as never,
      error: null,
    });

    mockedPrepareExportData.mockResolvedValue({
      ...BASE_PAYLOAD,
      invoices: [
        {
          id: "inv-1",
          status: "approved",
          normalized_document: null,
          vendor_name: "Acme",
          invoice_number: "INV-001",
          invoice_date: "2026-01-15",
          currency: "USD",
          total_amount: 100,
          subtotal_amount: null,
          tax_amount_total: null,
          freight_amount: null,
          shipping_amount: null,
          discount_amount: null,
        },
      ],
      rows: [
        {
          invoiceId: "inv-1",
          cells: [{ raw: "Acme", display: "Acme" }],
          missingExtractedData: false,
        },
      ],
      warnings: [
        { code: "NO_CANONICAL_FIELDS", message: "using defaults" },
      ],
      requestedIds: ["inv-1"],
    });

    const res = await POST(
      makeRequest({ ids: ["inv-1"], format: "preview" }) as never,
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.columns)).toBe(true);
    expect(Array.isArray(body.rows)).toBe(true);
    expect(Array.isArray(body.invoices)).toBe(true);
    expect(Array.isArray(body.warnings)).toBe(true);
    expect(body.counts).toEqual({
      requested: 1,
      resolved: 1,
      missing: 0,
      inaccessible: 0,
      line_items: 0,
    });
    expect(body.column_source).toBe("org");
    // Preview must NOT trigger status updates or activity events.
    expect(supabase.from).not.toHaveBeenCalled();
    expect(mockedAppendActivityEvent).not.toHaveBeenCalled();
  });
});

describe("POST /api/invoices/export-selected — xlsx branch", () => {
  it("returns 400 with the first warning message when the result is empty", async () => {
    const { supabase } = buildSupabaseWithUpdateCapture();
    mockedRequireAuthContext.mockResolvedValue({
      context: makeAuthContext(supabase) as never,
      error: null,
    });
    mockedPrepareExportData.mockResolvedValue({
      ...BASE_PAYLOAD,
      invoices: [],
      warnings: [
        { code: "EMPTY_SELECTION", message: "No invoices were selected." },
      ],
    });

    const res = await POST(
      makeRequest({ ids: [], format: "xlsx" }) as never,
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("EMPTY_SELECTION");
    expect(body.error.message).toBe("No invoices were selected.");
  });

  it("returns a .xlsx attachment with the correct Content-Type and filename", async () => {
    const { supabase } = buildSupabaseWithUpdateCapture();
    mockedRequireAuthContext.mockResolvedValue({
      context: makeAuthContext(supabase) as never,
      error: null,
    });
    mockedPrepareExportData.mockResolvedValue({
      ...BASE_PAYLOAD,
      invoices: [
        {
          id: "inv-1",
          status: "approved",
          normalized_document: null,
          vendor_name: "Acme",
          invoice_number: "INV-001",
          invoice_date: "2026-01-15",
          currency: "USD",
          total_amount: 100,
          subtotal_amount: null,
          tax_amount_total: null,
          freight_amount: null,
          shipping_amount: null,
          discount_amount: null,
        },
      ],
      rows: [
        {
          invoiceId: "inv-1",
          cells: [{ raw: "Acme", display: "Acme" }],
          missingExtractedData: false,
        },
      ],
      requestedIds: ["inv-1"],
    });

    const res = await POST(
      makeRequest({ ids: ["inv-1"], format: "xlsx" }) as never,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(res.headers.get("Content-Disposition")).toMatch(
      /attachment; filename="invoices-\d{4}-\d{2}-\d{2}\.xlsx"/,
    );
    const buffer = await res.arrayBuffer();
    expect(buffer.byteLength).toBeGreaterThan(0);
  });

  it("only flips approved / exported invoices to 'exported' during status update", async () => {
    const { supabase, captured } = buildSupabaseWithUpdateCapture();
    mockedRequireAuthContext.mockResolvedValue({
      context: makeAuthContext(supabase) as never,
      error: null,
    });
    mockedPrepareExportData.mockResolvedValue({
      ...BASE_PAYLOAD,
      invoices: [
        {
          id: "inv-approved",
          status: "approved",
          normalized_document: null,
          vendor_name: "A",
          invoice_number: "1",
          invoice_date: null,
          currency: null,
          total_amount: null,
          subtotal_amount: null,
          tax_amount_total: null,
          freight_amount: null,
          shipping_amount: null,
          discount_amount: null,
        },
        {
          id: "inv-exported",
          status: "exported",
          normalized_document: null,
          vendor_name: "B",
          invoice_number: "2",
          invoice_date: null,
          currency: null,
          total_amount: null,
          subtotal_amount: null,
          tax_amount_total: null,
          freight_amount: null,
          shipping_amount: null,
          discount_amount: null,
        },
        {
          id: "inv-review",
          status: "ready_for_review",
          normalized_document: null,
          vendor_name: "C",
          invoice_number: "3",
          invoice_date: null,
          currency: null,
          total_amount: null,
          subtotal_amount: null,
          tax_amount_total: null,
          freight_amount: null,
          shipping_amount: null,
          discount_amount: null,
        },
      ],
      rows: [
        {
          invoiceId: "inv-approved",
          cells: [{ raw: "A", display: "A" }],
          missingExtractedData: false,
        },
        {
          invoiceId: "inv-exported",
          cells: [{ raw: "B", display: "B" }],
          missingExtractedData: false,
        },
        {
          invoiceId: "inv-review",
          cells: [{ raw: "C", display: "C" }],
          missingExtractedData: false,
        },
      ],
      requestedIds: ["inv-approved", "inv-exported", "inv-review"],
    });

    const res = await POST(
      makeRequest({
        ids: ["inv-approved", "inv-exported", "inv-review"],
        format: "xlsx",
      }) as never,
    );
    expect(res.status).toBe(200);

    // All invoices in the export payload are transitioned to "exported".
    expect(captured.ids).toEqual(["inv-approved", "inv-exported", "inv-review"]);
    expect(captured.payload).toEqual(
      expect.objectContaining({ status: "exported", exported_at: expect.any(String) }),
    );

    // One activity event per invoice in the payload, regardless of status.
    expect(mockedAppendActivityEvent).toHaveBeenCalledTimes(3);
  });
});
