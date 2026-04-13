import { describe, expect, test, beforeEach } from "bun:test";
import { ReviewReminderScanner } from "../reminders/review-reminder.ts";
import type { SupabaseClient } from "../models.ts";

// ---------------------------------------------------------------------------
// Mock helpers
// ---------------------------------------------------------------------------

/** Build a fake invoice row. */
function fakeInvoice(overrides: Record<string, unknown> = {}) {
  return {
    id: "inv-001",
    org_id: "org-001",
    uploaded_by: "user-001",
    vendor_name: "Acme Foods",
    total_amount: 250.0,
    processed_at: new Date(Date.now() - 72 * 3_600_000).toISOString(), // 72h ago
    ...overrides,
  };
}

/** Create a mock SupabaseClient that returns configured data. */
function createMockDb(opts: {
  invoices?: Record<string, unknown>[];
  reminderCount?: number;
  rpcResult?: unknown;
  rpcError?: unknown;
}) {
  const rpcCalls: Record<string, unknown>[] = [];

  const mockDb: SupabaseClient = {
    from(table: string) {
      return {
        select(_cols: string) {
          const chain: any = {
            eq: (_col: string, _val: unknown) => chain,
            neq: (_col: string, _val: unknown) => chain,
            gte: (_col: string, _val: unknown) => chain,
            lt: (_col: string, _val: unknown) => chain,
            in: (_col: string, _vals: unknown[]) => chain,
            order: (_col: string, _opts?: { ascending?: boolean }) => chain,
            limit: (_n: number) => chain,
            maybeSingle: async () => ({ data: null }),
            then: undefined as any,
          };

          // Make chain thenable so `await` resolves it
          chain.then = (
            resolve: (v: any) => void,
            reject?: (e: any) => void,
          ) => {
            if (table === "invoices") {
              return Promise.resolve({
                data: opts.invoices ?? [],
              }).then(resolve, reject);
            }
            if (table === "activity_events") {
              // Return array of length = reminderCount
              const items = Array.from(
                { length: opts.reminderCount ?? 0 },
                (_, i) => ({ id: `evt-${i}` }),
              );
              return Promise.resolve({ data: items }).then(resolve, reject);
            }
            return Promise.resolve({ data: [] }).then(resolve, reject);
          };

          return chain;
        },
      };
    },
    async rpc(_fn: string, params: Record<string, unknown>) {
      rpcCalls.push(params);
      if (opts.rpcError) {
        return { data: null, error: opts.rpcError };
      }
      const data = "rpcResult" in opts ? opts.rpcResult : "evt-new-001";
      return { data, error: null };
    },
  };

  return { mockDb, rpcCalls };
}

const defaultOpts = {
  staleThresholdHours: 48,
  maxReminders: 5,
  batchLimit: 200,
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("ReviewReminderScanner", () => {
  let scanner: ReviewReminderScanner;

  beforeEach(() => {
    scanner = new ReviewReminderScanner(defaultOpts);
  });

  test("creates event with correct payload for stale invoice", async () => {
    const invoice = fakeInvoice();
    const { mockDb, rpcCalls } = createMockDb({
      invoices: [invoice],
      reminderCount: 0,
      rpcResult: "evt-new-001",
    });

    const result = await scanner.scan({ db: mockDb });

    expect(result.scanned).toBe(1);
    expect(result.created).toBe(1);
    expect(result.skipped).toBe(0);
    expect(result.errors).toBe(0);

    expect(rpcCalls).toHaveLength(1);
    const params = rpcCalls[0]!;
    expect(params.p_event_type).toBe("invoice.review_reminder");
    expect(params.p_category).toBe("invoice");
    expect(params.p_severity).toBe("info");
    expect(params.p_notification_policy).toBe("uploader_or_managers");
    expect(params.p_resource_type).toBe("invoice");
    expect(params.p_resource_id).toBe("inv-001");
    expect(params.p_org_id).toBe("org-001");
    expect(params.p_actor_user_id).toBeNull();

    const payload = params.p_payload as Record<string, unknown>;
    expect(payload.vendor_name).toBe("Acme Foods");
    expect(payload.total).toBe(250.0);
    expect(payload.uploaded_by_user_id).toBe("user-001");
    expect(typeof payload.hours_waiting).toBe("number");
    expect(payload.hours_waiting).toBeGreaterThanOrEqual(72);
  });

  test("uses correct dedupe key format", async () => {
    const { mockDb, rpcCalls } = createMockDb({
      invoices: [fakeInvoice()],
      reminderCount: 0,
    });

    await scanner.scan({ db: mockDb });

    const todayUtc = new Date().toISOString().slice(0, 10);
    expect(rpcCalls[0]!.p_dedupe_key).toBe(
      `review-reminder:inv-001:${todayUtc}`,
    );
  });

  test("defaults vendor_name to 'Unknown vendor' when null", async () => {
    const { mockDb, rpcCalls } = createMockDb({
      invoices: [fakeInvoice({ vendor_name: null })],
      reminderCount: 0,
    });

    await scanner.scan({ db: mockDb });

    const payload = rpcCalls[0]!.p_payload as Record<string, unknown>;
    expect(payload.vendor_name).toBe("Unknown vendor");
  });

  test("skips invoices that reached max reminder count", async () => {
    const { mockDb, rpcCalls } = createMockDb({
      invoices: [fakeInvoice()],
      reminderCount: 5, // equals maxReminders
    });

    const result = await scanner.scan({ db: mockDb });

    expect(result.scanned).toBe(1);
    expect(result.created).toBe(0);
    expect(result.skipped).toBe(1);
    expect(rpcCalls).toHaveLength(0);
  });

  test("handles deduped events (RPC returns null)", async () => {
    const { mockDb } = createMockDb({
      invoices: [fakeInvoice()],
      reminderCount: 0,
      rpcResult: null, // deduped
    });

    const result = await scanner.scan({ db: mockDb });

    expect(result.created).toBe(0);
    expect(result.skipped).toBe(1);
  });

  test("returns empty stats when no stale invoices", async () => {
    const { mockDb, rpcCalls } = createMockDb({ invoices: [] });

    const result = await scanner.scan({ db: mockDb });

    expect(result.scanned).toBe(0);
    expect(result.created).toBe(0);
    expect(result.skipped).toBe(0);
    expect(result.errors).toBe(0);
    expect(rpcCalls).toHaveLength(0);
  });

  test("handles RPC errors gracefully and continues", async () => {
    const inv1 = fakeInvoice({ id: "inv-001" });
    const inv2 = fakeInvoice({ id: "inv-002" });

    // First call errors, second succeeds
    let callCount = 0;
    const { mockDb } = createMockDb({
      invoices: [inv1, inv2],
      reminderCount: 0,
    });
    // Override rpc to error on first call
    const originalRpc = mockDb.rpc.bind(mockDb);
    mockDb.rpc = async (fn: string, params: Record<string, unknown>) => {
      callCount++;
      if (callCount === 1) {
        return { data: null, error: "connection timeout" };
      }
      return originalRpc(fn, params);
    };

    const result = await scanner.scan({ db: mockDb });

    expect(result.scanned).toBe(2);
    expect(result.errors).toBe(1);
    expect(result.created).toBe(1);
  });

  test("sets resource_type and resource_id correctly", async () => {
    const { mockDb, rpcCalls } = createMockDb({
      invoices: [fakeInvoice({ id: "inv-xyz" })],
      reminderCount: 0,
    });

    await scanner.scan({ db: mockDb });

    expect(rpcCalls[0]!.p_resource_type).toBe("invoice");
    expect(rpcCalls[0]!.p_resource_id).toBe("inv-xyz");
  });

  test("skips invoices with null processed_at", async () => {
    const { mockDb, rpcCalls } = createMockDb({
      invoices: [fakeInvoice({ processed_at: null })],
      reminderCount: 0,
    });

    const result = await scanner.scan({ db: mockDb });

    expect(result.scanned).toBe(1);
    expect(result.skipped).toBe(1);
    expect(result.created).toBe(0);
    expect(rpcCalls).toHaveLength(0);
  });

  test("passes null uploaded_by through to payload", async () => {
    const { mockDb, rpcCalls } = createMockDb({
      invoices: [fakeInvoice({ uploaded_by: null })],
      reminderCount: 0,
    });

    await scanner.scan({ db: mockDb });

    const payload = rpcCalls[0]!.p_payload as Record<string, unknown>;
    expect(payload.uploaded_by_user_id).toBeNull();
  });

  test("scanner name is 'review-reminder'", () => {
    expect(scanner.name).toBe("review-reminder");
  });
});
