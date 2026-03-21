import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

vi.mock("@/lib/authz", () => ({
  requireAuthContext: vi.fn(),
  assertLocationAccess: vi.fn(),
}));

// Mock createAdminClient for activity_events dual-read
const mockAdminFrom = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: mockAdminFrom,
  }),
}));

import { GET } from "./route";
import { assertLocationAccess, requireAuthContext } from "@/lib/authz";

const mockedRequireAuthContext = vi.mocked(requireAuthContext);
const mockedAssertLocationAccess = vi.mocked(assertLocationAccess);

beforeEach(() => {
  vi.clearAllMocks();
  mockedAssertLocationAccess.mockReturnValue(null);

  // Default: activity_events returns empty
  const activityBuilder: Record<string, ReturnType<typeof vi.fn>> = {};
  activityBuilder.select = vi.fn(() => activityBuilder);
  activityBuilder.eq = vi.fn(() => activityBuilder);
  activityBuilder.order = vi.fn(async () => ({ data: [], error: null }));
  mockAdminFrom.mockReturnValue(activityBuilder);
});

describe("GET /api/invoices/[id]/history", () => {
  it("returns chronological invoice history with actor details", async () => {
    const invoicesBuilder: Record<string, ReturnType<typeof vi.fn>> = {};
    invoicesBuilder.select = vi.fn(() => invoicesBuilder);
    invoicesBuilder.eq = vi.fn(() => invoicesBuilder);
    invoicesBuilder.single = vi.fn(async () => ({
      data: { id: "inv-1", location_id: "loc-1" },
      error: null,
    }));

    const auditLogsBuilder: Record<string, ReturnType<typeof vi.fn>> = {};
    auditLogsBuilder.select = vi.fn(() => auditLogsBuilder);
    auditLogsBuilder.eq = vi.fn(() => auditLogsBuilder);
    auditLogsBuilder.order = vi.fn(async () => ({
      data: [
        {
          id: "a1",
          user_id: "user-1",
          action: "invoice_uploaded",
          resource_type: "invoice",
          resource_id: "inv-1",
          changes: {},
          created_at: "2026-02-17T10:00:00Z",
        },
        {
          id: "a2",
          user_id: "user-1",
          action: "invoice_approved",
          resource_type: "invoice",
          resource_id: "inv-1",
          changes: {},
          created_at: "2026-02-17T10:05:00Z",
        },
      ],
      error: null,
    }));

    const usersBuilder: Record<string, ReturnType<typeof vi.fn>> = {};
    usersBuilder.select = vi.fn(() => usersBuilder);
    usersBuilder.in = vi.fn(async () => ({
      data: [{ id: "user-1", email: "ops@example.com", display_name: "Ops" }],
      error: null,
    }));

    mockedRequireAuthContext.mockResolvedValue({
      context: {
        orgId: "org-1",
        supabase: {
          from: vi.fn((table: string) => {
            if (table === "invoices") return invoicesBuilder;
            if (table === "audit_logs") return auditLogsBuilder;
            if (table === "users") return usersBuilder;
            throw new Error(`Unexpected table: ${table}`);
          }),
        },
      } as never,
      error: null,
    });

    const response = await GET(new Request("http://localhost") as never, {
      params: Promise.resolve({ id: "inv-1" }),
    });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.history).toHaveLength(2);
    expect(body.history[0].action).toBe("invoice_uploaded");
    expect(body.history[1].action).toBe("invoice_approved");
    expect(body.history[0].actor.email).toBe("ops@example.com");
  });

  it("returns location guard response when location access fails", async () => {
    const invoicesBuilder: Record<string, ReturnType<typeof vi.fn>> = {};
    invoicesBuilder.select = vi.fn(() => invoicesBuilder);
    invoicesBuilder.eq = vi.fn(() => invoicesBuilder);
    invoicesBuilder.single = vi.fn(async () => ({
      data: { id: "inv-1", location_id: "loc-2" },
      error: null,
    }));

    mockedRequireAuthContext.mockResolvedValue({
      context: {
        supabase: { from: vi.fn(() => invoicesBuilder) },
      } as never,
      error: null,
    });
    mockedAssertLocationAccess.mockReturnValue(
      NextResponse.json(
        { error: { code: "LOCATION_SCOPE_VIOLATION" } },
        { status: 403 }
      )
    );

    const response = await GET(new Request("http://localhost") as never, {
      params: Promise.resolve({ id: "inv-1" }),
    });

    expect(response.status).toBe(403);
  });
});
