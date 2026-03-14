import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/authz", () => ({
  assertRole: vi.fn(),
  requireAuthContext: vi.fn(),
}));

vi.mock("@/lib/audit-log", () => ({
  writeAuditLog: vi.fn(),
}));

import { assertRole, requireAuthContext } from "@/lib/authz";
import { writeAuditLog } from "@/lib/audit-log";
import { GET, POST } from "./route";

const mockedAssertRole = vi.mocked(assertRole);
const mockedRequireAuthContext = vi.mocked(requireAuthContext);
const mockedWriteAuditLog = vi.mocked(writeAuditLog);

beforeEach(() => {
  vi.clearAllMocks();
  mockedAssertRole.mockReturnValue(null);
  mockedRequireAuthContext.mockResolvedValue({
    context: {
      orgId: "org-1",
      role: "manager",
      supabase: {
        from: vi.fn(() => ({
          insert: vi.fn(() => ({
            select: vi.fn(() => ({
              single: vi.fn(async () => ({
                data: {
                  id: "vr-1",
                  vendor_name: "Acme Supplies",
                  is_active: true,
                },
                error: null,
              })),
            })),
          })),
        })),
      },
    } as never,
    error: null,
  });
});

describe("POST /api/vendor-rules", () => {
  it("returns a role guard response for staff on GET", async () => {
    mockedRequireAuthContext.mockResolvedValue({
      context: { role: "staff" } as never,
      error: null,
    });
    mockedAssertRole.mockReturnValueOnce({
      status: 403,
      json: async () => ({ error: { code: "FORBIDDEN_ROLE" } }),
    } as never);

    const response = await GET();
    expect(response.status).toBe(403);
  });

  it("allows managers to create vendor rules", async () => {
    const response = await POST(
      new Request("http://localhost/api/vendor-rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vendor_name: "Acme Supplies",
          category: "repairs",
        }),
      }) as never
    );

    expect(response.status).toBe(201);
    expect(mockedAssertRole).toHaveBeenCalledWith(
      expect.objectContaining({ role: "manager" }),
      ["admin", "manager"]
    );
    expect(mockedWriteAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "vendor_rule_created",
      })
    );
  });

  it("allows managers to read vendor rules", async () => {
    mockedRequireAuthContext.mockResolvedValue({
      context: {
        role: "manager",
        supabase: {
          from: vi.fn(() => ({
            select: vi.fn(() => ({
              order: vi.fn(async () => ({
                data: [{ id: "vr-1", vendor_name: "Acme Supplies" }],
                error: null,
              })),
            })),
          })),
        },
      } as never,
      error: null,
    });

    const response = await GET();
    expect(response.status).toBe(200);
    expect(mockedAssertRole).toHaveBeenCalledWith(
      expect.objectContaining({ role: "manager" }),
      ["admin", "manager"]
    );
  });
});
