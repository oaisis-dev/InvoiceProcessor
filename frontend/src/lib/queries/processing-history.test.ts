import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: vi.fn(),
}));

import { createServerClient } from "@/lib/supabase/server";
import { getProcessingHistory } from "./processing-history";

type QueryResult = {
  data: unknown;
  count?: number | null;
  error: { message: string } | null;
};

function createMockBuilder(result: QueryResult) {
  const builder: Record<string, ReturnType<typeof vi.fn>> = {};
  const chainMethods = [
    "select",
    "eq",
    "gte",
    "lte",
    "order",
    "range",
  ] as const;

  for (const method of chainMethods) {
    builder[method] = vi.fn().mockReturnValue(builder);
  }

  builder.then = vi.fn((resolve: (value: QueryResult) => void) =>
    resolve(result)
  );

  return builder;
}

function createMockSupabase(result: QueryResult) {
  const builder = createMockBuilder(result);

  return {
    client: {
      from: vi.fn().mockReturnValue(builder),
    },
    builder,
  };
}

const mockedCreateServerClient = vi.mocked(createServerClient);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getProcessingHistory", () => {
  it("applies deterministic ordering and all supported filters", async () => {
    const { client, builder } = createMockSupabase({
      data: [
        {
          id: "job-1",
          invoice_id: "inv-1",
          status: "failed",
          stage: "ocr",
          attempt: 1,
          started_at: null,
          completed_at: null,
          error_message: "OCR failed",
          metadata: {},
          created_at: "2026-02-16T10:00:00.000Z",
          invoice: {
            vendor_name: "Vendor",
            invoice_number: "INV-1",
            source: "email",
          },
        },
      ],
      count: 1,
      error: null,
    });

    mockedCreateServerClient.mockResolvedValue(client as never);

    const result = await getProcessingHistory({
      status: "failed",
      invoiceId: "inv-1",
      dateFrom: "2026-02-01T00:00:00.000Z",
      dateTo: "2026-02-16T23:59:59.999Z",
      page: 2,
      perPage: 10,
    });

    expect(result.count).toBe(1);
    expect(result.data).toHaveLength(1);
    expect(builder.order).toHaveBeenNthCalledWith(1, "created_at", {
      ascending: false,
    });
    expect(builder.order).toHaveBeenNthCalledWith(2, "id", {
      ascending: false,
    });
    expect(builder.eq).toHaveBeenCalledWith("status", "failed");
    expect(builder.eq).toHaveBeenCalledWith("invoice_id", "inv-1");
    expect(builder.gte).toHaveBeenCalledWith(
      "created_at",
      "2026-02-01T00:00:00.000Z"
    );
    expect(builder.lte).toHaveBeenCalledWith(
      "created_at",
      "2026-02-16T23:59:59.999Z"
    );
    expect(builder.range).toHaveBeenCalledWith(10, 19);

    const hasOrgFilter = builder.eq.mock.calls.some(
      ([column]: [string, unknown]) => column === "org_id"
    );
    expect(hasOrgFilter).toBe(false);
  });

  it("returns an empty list and zero count when no rows match", async () => {
    const { client } = createMockSupabase({
      data: [],
      count: 0,
      error: null,
    });

    mockedCreateServerClient.mockResolvedValue(client as never);

    const result = await getProcessingHistory({});

    expect(result).toEqual({ data: [], count: 0 });
  });
});
