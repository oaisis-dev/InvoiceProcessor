import { describe, expect, it, vi, beforeEach } from "vitest";
import { POST } from "./route";

const mockAuth = vi.fn();
const mockCreateServerClient = vi.fn();
const mockCreateAdminClient = vi.fn();

vi.mock("@clerk/nextjs/server", () => ({
  auth: (...args: unknown[]) => mockAuth(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: (...args: unknown[]) => mockCreateServerClient(...args),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: (...args: unknown[]) => mockCreateAdminClient(...args),
}));

type QueryResult<T> = {
  data: T;
  error: { message: string } | null;
};

function createUsersBuilder(result: QueryResult<{ id: string; org_id: string } | null>) {
  const builder: Record<string, unknown> = {};
  builder.select = vi.fn(() => builder);
  builder.eq = vi.fn(() => builder);
  builder.single = vi.fn(async () => result);
  return builder;
}

function createInvoicesBuilder(options: {
  fetchResult: QueryResult<Record<string, unknown> | null>;
  updateResult?: QueryResult<null>;
}) {
  let updatePayload: Record<string, unknown> | null = null;
  let mode: "fetch" | "update" = "fetch";
  const builder: Record<string, unknown> = {};

  builder.select = vi.fn(() => builder);
  builder.eq = vi.fn(() => {
    if (mode === "update") {
      return options.updateResult ?? { data: null, error: null };
    }
    return builder;
  });
  builder.single = vi.fn(async () => options.fetchResult);
  builder.update = vi.fn((payload: Record<string, unknown>) => {
    mode = "update";
    updatePayload = payload;
    return builder;
  });

  return {
    builder,
    getUpdatePayload: () => updatePayload,
  };
}

function createOrganizationBuilder(
  result: QueryResult<{ settings: Record<string, unknown> } | null>
) {
  const builder: Record<string, unknown> = {};
  builder.select = vi.fn(() => builder);
  builder.eq = vi.fn(() => builder);
  builder.single = vi.fn(async () => result);
  return builder;
}

function createLineItemsBuilder(result: QueryResult<unknown[]>) {
  const builder: Record<string, unknown> = {};
  builder.select = vi.fn(() => builder);
  builder.eq = vi.fn(() => builder);
  builder.order = vi.fn(async () => result);
  return builder;
}

function setupExportSupabase(options?: {
  invoice?: QueryResult<Record<string, unknown> | null>;
  organization?: QueryResult<{ settings: Record<string, unknown> } | null>;
  lineItems?: QueryResult<unknown[]>;
}) {
  const usersBuilder = createUsersBuilder({
    data: { id: "user-1", org_id: "org-1" },
    error: null,
  });

  const invoicesBuilderState = createInvoicesBuilder({
    fetchResult: options?.invoice ?? {
      data: {
        id: "inv-1",
        org_id: "org-1",
        location_id: "loc-1",
        status: "approved",
        vendor_name: "Vendor",
        invoice_number: "123",
        invoice_date: "2026-01-10",
        total_amount: 120.5,
        metadata: {},
      },
      error: null,
    },
    updateResult: { data: null, error: null },
  });

  const organizationsBuilder = createOrganizationBuilder(
    options?.organization ?? {
      data: {
        settings: {
          export_routing: {
            mode: "per_location",
            org_default_destination: "gsheets://org-default",
            location_overrides: {
              "loc-1": "gsheets://downtown",
            },
          },
        },
      },
      error: null,
    }
  );

  const lineItemsBuilder = createLineItemsBuilder(
    options?.lineItems ?? {
      data: [{ id: "li-1", invoice_id: "inv-1", sort_order: 1 }],
      error: null,
    }
  );

  const supabase = {
    from: vi.fn((table: string) => {
      if (table === "users") return usersBuilder;
      if (table === "invoices") return invoicesBuilderState.builder;
      if (table === "organizations") return organizationsBuilder;
      if (table === "invoice_line_items") return lineItemsBuilder;
      throw new Error(`Unexpected table in test: ${table}`);
    }),
  };

  mockCreateServerClient.mockResolvedValue(supabase);

  const insertMock = vi.fn(async () => ({ error: null }));
  mockCreateAdminClient.mockReturnValue({
    from: vi.fn(() => ({
      insert: insertMock,
    })),
  });

  return {
    invoicesBuilderState,
    insertMock,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ userId: "test_user_id" });
});

describe("/api/invoices/[id]/export", () => {
  it("uses per-location override destination when present", async () => {
    const { insertMock } = setupExportSupabase();

    const req = new Request("http://localhost/api/invoices/inv-1/export", {
      method: "POST",
    });
    const res = await POST(req as never, {
      params: Promise.resolve({ id: "inv-1" }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.destination).toBe("gsheets://downtown");
    expect(body.destination_source).toBe("location_override");
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        changes: expect.objectContaining({
          destination: "gsheets://downtown",
          destination_source: "location_override",
          previous_status: "approved",
          re_export: false,
        }),
      })
    );
  });

  it("falls back to org default destination when override is missing", async () => {
    setupExportSupabase({
      organization: {
        data: {
          settings: {
            export_routing: {
              mode: "per_location",
              org_default_destination: "gsheets://org-default",
              location_overrides: {},
            },
          },
        },
        error: null,
      },
    });

    const req = new Request("http://localhost/api/invoices/inv-1/export", {
      method: "POST",
    });
    const res = await POST(req as never, {
      params: Promise.resolve({ id: "inv-1" }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.destination).toBe("gsheets://org-default");
    expect(body.destination_source).toBe("org_default");
  });

  it("returns 422 when export destination is unresolved", async () => {
    const { invoicesBuilderState } = setupExportSupabase({
      organization: {
        data: {
          settings: {
            export_routing: {
              mode: "org_wide",
              org_default_destination: "",
              location_overrides: {},
            },
          },
        },
        error: null,
      },
    });

    const req = new Request("http://localhost/api/invoices/inv-1/export", {
      method: "POST",
    });
    const res = await POST(req as never, {
      params: Promise.resolve({ id: "inv-1" }),
    });

    expect(res.status).toBe(422);
    expect(invoicesBuilderState.getUpdatePayload()).toBeNull();
  });

  it("records destination metadata on invoice update", async () => {
    const { invoicesBuilderState } = setupExportSupabase();

    const req = new Request("http://localhost/api/invoices/inv-1/export", {
      method: "POST",
    });
    const res = await POST(req as never, {
      params: Promise.resolve({ id: "inv-1" }),
    });
    expect(res.status).toBe(200);

    expect(invoicesBuilderState.getUpdatePayload()).toEqual(
      expect.objectContaining({
        status: "exported",
        metadata: expect.objectContaining({
          export: expect.objectContaining({
            destination: "gsheets://downtown",
            destination_source: "location_override",
          }),
        }),
      })
    );
  });

  it("allows re-export from exported status and marks audit as re-export", async () => {
    const { insertMock } = setupExportSupabase({
      invoice: {
        data: {
          id: "inv-1",
          org_id: "org-1",
          location_id: "loc-1",
          status: "exported",
          vendor_name: "Vendor",
          invoice_number: "123",
          invoice_date: "2026-01-10",
          total_amount: 120.5,
          metadata: {},
        },
        error: null,
      },
    });

    const req = new Request("http://localhost/api/invoices/inv-1/export", {
      method: "POST",
    });
    const res = await POST(req as never, {
      params: Promise.resolve({ id: "inv-1" }),
    });

    expect(res.status).toBe(200);
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        changes: expect.objectContaining({
          previous_status: "exported",
          re_export: true,
          destination: "gsheets://downtown",
          destination_source: "location_override",
        }),
      })
    );
  });

  it("rejects export when invoice is not approved or exported", async () => {
    setupExportSupabase({
      invoice: {
        data: {
          id: "inv-1",
          org_id: "org-1",
          location_id: "loc-1",
          status: "ready_for_review",
          metadata: {},
        },
        error: null,
      },
    });

    const req = new Request("http://localhost/api/invoices/inv-1/export", {
      method: "POST",
    });
    const res = await POST(req as never, {
      params: Promise.resolve({ id: "inv-1" }),
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.message).toContain("approved or exported");
  });
});
