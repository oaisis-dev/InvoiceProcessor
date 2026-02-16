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

function createQueryBuilder(result: QueryResult, onUpdate?: (payload: Record<string, unknown>) => void) {
  const builder: Record<string, ReturnType<typeof vi.fn>> = {};

  builder.select = vi.fn().mockReturnValue(builder);
  builder.eq = vi.fn().mockReturnValue(builder);
  builder.update = vi.fn((payload: Record<string, unknown>) => {
    onUpdate?.(payload);
    return builder;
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
  let invoiceUpdate: Record<string, unknown> | null = null;
  const from = vi.fn((table: string) => {
    const step = steps.shift();
    if (!step) throw new Error(`Unexpected query on table: ${table}`);
    if (step.table !== table) {
      throw new Error(`Expected table ${step.table} but received ${table}`);
    }

    return createQueryBuilder(step.result, table === "invoices" ? (payload) => {
      invoiceUpdate = payload;
    } : undefined);
  });

  return {
    client: { from },
    getInvoiceUpdate: () => invoiceUpdate,
  };
}

const mockedAuth = vi.mocked(auth);
const mockedCreateServerClient = vi.mocked(createServerClient);
const mockedCreateAdminClient = vi.mocked(createAdminClient);

beforeEach(() => {
  vi.clearAllMocks();
  mockedAuth.mockResolvedValue({ userId: "clerk_user_1" } as never);
});

describe("POST /api/invoices/[id]/approve", () => {
  it("approves invoices in ready_for_review", async () => {
    const { client, getInvoiceUpdate } = createSupabaseWithSteps([
      { table: "users", result: { data: { id: "user-1", org_id: "org-1" } } },
      { table: "invoices", result: { data: { id: "inv-1", status: "ready_for_review" } } },
      { table: "invoices", result: { data: { id: "inv-1", status: "approved" }, error: null } },
    ]);

    mockedCreateServerClient.mockResolvedValue(client as never);
    mockedCreateAdminClient.mockReturnValue({
      from: vi.fn(() => ({
        insert: vi.fn().mockResolvedValue({ error: null }),
      })),
    } as never);

    const response = await POST(new Request("http://localhost") as never, {
      params: Promise.resolve({ id: "inv-1" }),
    });

    expect(response.status).toBe(200);
    expect(getInvoiceUpdate()).toMatchObject({ status: "approved" });
  });

  it("rejects non-review statuses and does not reference legacy needs_manual_review", async () => {
    const { client } = createSupabaseWithSteps([
      { table: "users", result: { data: { id: "user-1", org_id: "org-1" } } },
      { table: "invoices", result: { data: { id: "inv-1", status: "processing" } } },
    ]);

    mockedCreateServerClient.mockResolvedValue(client as never);
    mockedCreateAdminClient.mockReturnValue({ from: vi.fn() } as never);

    const response = await POST(new Request("http://localhost") as never, {
      params: Promise.resolve({ id: "inv-1" }),
    });

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toContain("ready_for_review");
    expect(body.error).not.toContain("needs_manual_review");
  });
});
