import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: vi.fn(),
}));

import { auth } from "@clerk/nextjs/server";
import { createServerClient } from "@/lib/supabase/server";
import { GET } from "./route";

type QueryResult = {
  data?: unknown;
  error?: { message: string } | null;
};

function createQueryBuilder(result: QueryResult) {
  const builder: Record<string, ReturnType<typeof vi.fn>> = {};

  builder.select = vi.fn().mockReturnValue(builder);
  builder.eq = vi.fn().mockReturnValue(builder);
  builder.single = vi
    .fn()
    .mockResolvedValue({ data: result.data ?? null, error: result.error ?? null });
  builder.then = vi.fn((resolve: (value: QueryResult) => void) =>
    resolve({ data: result.data ?? null, error: result.error ?? null })
  );

  return builder;
}

function createSupabaseWithSteps(steps: Array<{ table: string; result: QueryResult }>) {
  const from = vi.fn((table: string) => {
    const step = steps.shift();
    if (!step) throw new Error(`Unexpected query on table: ${table}`);
    if (step.table !== table) {
      throw new Error(`Expected table ${step.table} but received ${table}`);
    }
    return createQueryBuilder(step.result);
  });

  return { from };
}

const mockedAuth = vi.mocked(auth);
const mockedCreateServerClient = vi.mocked(createServerClient);

beforeEach(() => {
  vi.clearAllMocks();
  mockedAuth.mockResolvedValue({ userId: "clerk_user_1" } as never);
});

describe("GET /api/invoices/[id]/status", () => {
  it("returns 401 when user is not authenticated", async () => {
    mockedAuth.mockResolvedValue({ userId: null } as never);

    const response = await GET(new Request("http://localhost") as never, {
      params: Promise.resolve({ id: "inv-1" }),
    });

    expect(response.status).toBe(401);
  });

  it("returns 404 when invoice is not found", async () => {
    const supabase = createSupabaseWithSteps([
      { table: "users", result: { data: { id: "user-1" } } },
      { table: "invoices", result: { data: null, error: { message: "not found" } } },
    ]);
    mockedCreateServerClient.mockResolvedValue(supabase as never);

    const response = await GET(new Request("http://localhost") as never, {
      params: Promise.resolve({ id: "inv-missing" }),
    });

    expect(response.status).toBe(404);
  });

  it("returns invoice status payload for authorized users", async () => {
    const payload = {
      id: "inv-1",
      status: "processing",
      progress: 45,
      processing_stage: "ocr",
      error_message: null,
      updated_at: "2026-02-16T00:00:00.000Z",
    };

    const supabase = createSupabaseWithSteps([
      { table: "users", result: { data: { id: "user-1" } } },
      { table: "invoices", result: { data: payload } },
    ]);
    mockedCreateServerClient.mockResolvedValue(supabase as never);

    const response = await GET(new Request("http://localhost") as never, {
      params: Promise.resolve({ id: "inv-1" }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(payload);
  });
});
