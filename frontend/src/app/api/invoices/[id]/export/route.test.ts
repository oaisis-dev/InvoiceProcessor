import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(),
}));

import { auth } from "@clerk/nextjs/server";
import { createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { POST } from "./route";

type QueryResult = {
  data?: unknown;
  error?: { message: string } | null;
};

function createQueryBuilder(table: string, result: QueryResult, trackers: {
  updates: Array<{ table: string; payload: Record<string, unknown> }>;
  inserts: Array<{ table: string; payload: unknown }>;
}) {
  const builder: Record<string, ReturnType<typeof vi.fn>> = {};

  builder.select = vi.fn().mockReturnValue(builder);
  builder.eq = vi.fn().mockReturnValue(builder);
  builder.order = vi.fn().mockReturnValue(builder);
  builder.update = vi.fn((payload: Record<string, unknown>) => {
    trackers.updates.push({ table, payload });
    return builder;
  });
  builder.insert = vi.fn((payload: unknown) => {
    trackers.inserts.push({ table, payload });
    return Promise.resolve({ data: null, error: null });
  });
  builder.single = vi
    .fn()
    .mockResolvedValue({ data: result.data ?? null, error: result.error ?? null });
  builder.then = vi.fn((resolve: (value: QueryResult) => void) =>
    resolve({ data: result.data ?? null, error: result.error ?? null })
  );

  return builder;
}

function createSupabaseWithSteps(steps: Array<{ table: string; result: QueryResult }>) {
  const trackers = {
    updates: [] as Array<{ table: string; payload: Record<string, unknown> }>,
    inserts: [] as Array<{ table: string; payload: unknown }>,
  };

  const from = vi.fn((table: string) => {
    const step = steps.shift();
    if (!step) throw new Error(`Unexpected query on table: ${table}`);
    if (step.table !== table) {
      throw new Error(`Expected table ${step.table} but received ${table}`);
    }
    return createQueryBuilder(table, step.result, trackers);
  });

  return { client: { from }, trackers };
}

const mockedAuth = vi.mocked(auth);
const mockedCreateServerClient = vi.mocked(createServerClient);
const mockedCreateAdminClient = vi.mocked(createAdminClient);

beforeEach(() => {
  vi.clearAllMocks();
  mockedAuth.mockResolvedValue({ userId: "clerk_user_1" } as never);
});

describe("POST /api/invoices/[id]/export", () => {
  it("exports approved invoices and records non-re-export audit metadata", async () => {
    const { client, trackers } = createSupabaseWithSteps([
      { table: "users", result: { data: { id: "user-1", org_id: "org-1" } } },
      {
        table: "invoices",
        result: {
          data: {
            id: "inv-1",
            status: "approved",
            vendor_name: "Vendor",
            invoice_number: "INV-1",
            invoice_date: "2026-02-16",
            total_amount: 42,
            metadata: {},
          },
        },
      },
      { table: "invoice_line_items", result: { data: [{ id: "li-1" }] } },
      { table: "invoices", result: { error: null } },
    ]);

    const auditPayloads: unknown[] = [];
    mockedCreateServerClient.mockResolvedValue(client as never);
    mockedCreateAdminClient.mockReturnValue({
      from: vi.fn((table: string) => {
        expect(table).toBe("audit_logs");
        return {
          insert: vi.fn((payload: unknown) => {
            auditPayloads.push(payload);
            return Promise.resolve({ error: null });
          }),
        };
      }),
    } as never);

    const response = await POST(new Request("http://localhost") as never, {
      params: Promise.resolve({ id: "inv-1" }),
    });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.invoice.status).toBe("exported");

    const invoiceUpdate = trackers.updates.find((entry) => entry.table === "invoices");
    expect(invoiceUpdate?.payload.status).toBe("exported");
    expect(invoiceUpdate?.payload.exported_at).toEqual(expect.any(String));

    expect(auditPayloads).toHaveLength(1);
    expect(auditPayloads[0]).toMatchObject({
      action: "exported",
      resource_id: "inv-1",
      changes: {
        re_export: false,
        previous_status: "approved",
      },
    });
  });

  it("allows re-export from exported status and marks audit as re-export", async () => {
    const { client, trackers } = createSupabaseWithSteps([
      { table: "users", result: { data: { id: "user-1", org_id: "org-1" } } },
      {
        table: "invoices",
        result: {
          data: {
            id: "inv-1",
            status: "exported",
            vendor_name: "Vendor",
            invoice_number: "INV-1",
            invoice_date: "2026-02-16",
            total_amount: 42,
            metadata: {},
          },
        },
      },
      { table: "invoice_line_items", result: { data: [{ id: "li-1" }] } },
      { table: "invoices", result: { error: null } },
    ]);

    const auditPayloads: unknown[] = [];
    mockedCreateServerClient.mockResolvedValue(client as never);
    mockedCreateAdminClient.mockReturnValue({
      from: vi.fn(() => ({
        insert: vi.fn((payload: unknown) => {
          auditPayloads.push(payload);
          return Promise.resolve({ error: null });
        }),
      })),
    } as never);

    const response = await POST(new Request("http://localhost") as never, {
      params: Promise.resolve({ id: "inv-1" }),
    });

    expect(response.status).toBe(200);

    const invoiceUpdate = trackers.updates.find((entry) => entry.table === "invoices");
    expect(invoiceUpdate?.payload.status).toBe("exported");
    expect(trackers.inserts.some((entry) => entry.table === "invoices")).toBe(false);

    expect(auditPayloads[0]).toMatchObject({
      changes: {
        re_export: true,
        previous_status: "exported",
      },
    });
  });

  it("rejects export when invoice is not approved/exported", async () => {
    const { client } = createSupabaseWithSteps([
      { table: "users", result: { data: { id: "user-1", org_id: "org-1" } } },
      {
        table: "invoices",
        result: {
          data: {
            id: "inv-1",
            status: "ready_for_review",
          },
        },
      },
    ]);

    mockedCreateServerClient.mockResolvedValue(client as never);
    mockedCreateAdminClient.mockReturnValue({
      from: vi.fn(),
    } as never);

    const response = await POST(new Request("http://localhost") as never, {
      params: Promise.resolve({ id: "inv-1" }),
    });

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toContain("approved");
    expect(body.error).toContain("exported");
  });
});
