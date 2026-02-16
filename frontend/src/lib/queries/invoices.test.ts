import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InvoiceSource } from "@/types/database";

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: vi.fn(),
}));

import { createServerClient } from "@/lib/supabase/server";
import {
  getCanonicalDashboardStats,
  getDashboardStats,
  getInvoiceSourceCount,
  getRecentInvoices,
  mapCanonicalDashboardStatsToUi,
} from "./invoices";

type QueryResult = {
  data: unknown;
  count?: number | null;
  error: { message: string } | null;
};

type MockBuilder = ReturnType<typeof createMockBuilder>;

function createMockBuilder(result: QueryResult) {
  const builder: Record<string, ReturnType<typeof vi.fn>> = {};
  const chainMethods = [
    "select",
    "eq",
    "neq",
    "gte",
    "lte",
    "ilike",
    "or",
    "order",
    "range",
    "limit",
  ] as const;

  for (const method of chainMethods) {
    builder[method] = vi.fn().mockReturnValue(builder);
  }

  builder.single = vi.fn().mockResolvedValue(result);
  builder.then = vi.fn((resolve: (value: QueryResult) => void) =>
    resolve(result)
  );

  return builder;
}

function createMockSupabase(resultQueue: QueryResult[]) {
  const calls: Array<{ table: string; builder: MockBuilder }> = [];

  const from = vi.fn((table: string) => {
    const nextResult = resultQueue.shift() ?? {
      data: [],
      count: 0,
      error: null,
    };
    const builder = createMockBuilder(nextResult);
    calls.push({ table, builder });
    return builder;
  });

  return {
    client: { from },
    calls,
  };
}

const mockedCreateServerClient = vi.mocked(createServerClient);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("invoices query helpers", () => {
  it("returns canonical dashboard stats with required OpenAPI fields", async () => {
    const { client, calls } = createMockSupabase([
      { data: null, count: 50, error: null },
      { data: null, count: 12, error: null },
      { data: null, count: 9, error: null },
      { data: null, count: 4, error: null },
      { data: null, count: 7, error: null },
      { data: null, count: 3, error: null },
      { data: null, count: 6, error: null },
      { data: null, count: 2, error: null },
      { data: null, count: 5, error: null },
      { data: null, count: 18, error: null },
    ]);

    mockedCreateServerClient.mockResolvedValue(client as never);

    const stats = await getCanonicalDashboardStats();

    expect(stats).toMatchObject({
      total_invoices: 50,
      pending_review: 12,
      approved: 9,
      failed: 4,
      processing: 7,
      queued: 3,
      uploaded: 6,
      cancelled: 2,
      exported: 5,
      processed_today: 18,
      total_amount: null,
      avg_processing_time_minutes: null,
    });

    expect(calls.every((call) => call.table === "invoices")).toBe(true);

    const allEqCalls = calls.flatMap((call) => call.builder.eq.mock.calls);
    expect(allEqCalls.some(([column]) => column === "org_id")).toBe(false);
  });

  it("maps canonical dashboard stats to current UI card shape", () => {
    const mapped = mapCanonicalDashboardStatsToUi(
      {
        total_invoices: 100,
        pending_review: 11,
        approved: 20,
        failed: 3,
        processing: 7,
        queued: 5,
        uploaded: 9,
        cancelled: 2,
        exported: 8,
        processed_today: 14,
        total_amount: null,
        avg_processing_time_minutes: null,
      },
      6
    );

    expect(mapped).toEqual({
      total: 100,
      pending: 27,
      approved: 20,
      failed: 3,
      queued: 5,
      exported: 8,
      processed_today: 14,
      suspected_duplicates: 6,
    });
  });

  it("uses canonical stats query plus duplicate count for UI dashboard stats", async () => {
    const { client, calls } = createMockSupabase([
      { data: null, count: 12, error: null },
      { data: null, count: 3, error: null },
      { data: null, count: 4, error: null },
      { data: null, count: 1, error: null },
      { data: null, count: 2, error: null },
      { data: null, count: 1, error: null },
      { data: null, count: 5, error: null },
      { data: null, count: 1, error: null },
      { data: null, count: 0, error: null },
      { data: null, count: 7, error: null },
      { data: null, count: 2, error: null },
    ]);

    mockedCreateServerClient.mockResolvedValue(client as never);

    const stats = await getDashboardStats();

    expect(stats.suspected_duplicates).toBe(2);
    expect(calls[calls.length - 1]?.builder.eq).toHaveBeenCalledWith(
      "duplicate_status",
      "suspected"
    );
  });

  it("returns recent invoices with deterministic order and limit", async () => {
    const invoices = [{ id: "inv-1" }, { id: "inv-2" }];
    const { client, calls } = createMockSupabase([
      { data: invoices, count: null, error: null },
    ]);

    mockedCreateServerClient.mockResolvedValue(client as never);

    const data = await getRecentInvoices(5);

    expect(data).toEqual(invoices);
    expect(calls[0]?.builder.order).toHaveBeenNthCalledWith(1, "uploaded_at", {
      ascending: false,
    });
    expect(calls[0]?.builder.order).toHaveBeenNthCalledWith(2, "id", {
      ascending: false,
    });
    expect(calls[0]?.builder.limit).toHaveBeenCalledWith(5);
  });

  it("returns source-specific count without loading full invoice rows", async () => {
    const { client, calls } = createMockSupabase([
      { data: null, count: 14, error: null },
    ]);

    mockedCreateServerClient.mockResolvedValue(client as never);

    const count = await getInvoiceSourceCount("email" satisfies InvoiceSource);

    expect(count).toBe(14);
    expect(calls[0]?.builder.select).toHaveBeenCalledWith("id", {
      head: true,
      count: "exact",
    });
    expect(calls[0]?.builder.eq).toHaveBeenCalledWith("source", "email");
  });
});
