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
import { DELETE, PUT } from "./route";

const mockedAssertRole = vi.mocked(assertRole);
const mockedRequireAuthContext = vi.mocked(requireAuthContext);
const mockedWriteAuditLog = vi.mocked(writeAuditLog);

beforeEach(() => {
  vi.clearAllMocks();
  mockedAssertRole.mockReturnValue(null);
});

describe("/api/vendor-rules/[id]", () => {
  it("allows managers to update vendor rules", async () => {
    mockedRequireAuthContext.mockResolvedValue({
      context: {
        role: "manager",
        supabase: {
          from: vi.fn(() => ({
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn(async () => ({
                  data: {
                    id: "vr-1",
                    vendor_name: "Old Vendor",
                    is_active: true,
                  },
                  error: null,
                })),
              })),
            })),
            update: vi.fn(() => ({
              eq: vi.fn(() => ({
                select: vi.fn(() => ({
                  single: vi.fn(async () => ({
                    data: {
                      id: "vr-1",
                      vendor_name: "New Vendor",
                      is_active: true,
                    },
                    error: null,
                  })),
                })),
              })),
            })),
          })),
        },
      } as never,
      error: null,
    });

    const response = await PUT(
      new Request("http://localhost/api/vendor-rules/vr-1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vendor_name: "New Vendor" }),
      }) as never,
      { params: Promise.resolve({ id: "vr-1" }) }
    );

    expect(response.status).toBe(200);
    expect(mockedAssertRole).toHaveBeenCalledWith(
      expect.objectContaining({ role: "manager" }),
      ["admin", "manager"]
    );
    expect(mockedWriteAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "vendor_rule_updated",
      })
    );
  });

  it("allows managers to delete vendor rules", async () => {
    mockedRequireAuthContext.mockResolvedValue({
      context: {
        role: "manager",
        supabase: {
          from: vi.fn(() => ({
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn(async () => ({
                  data: {
                    id: "vr-1",
                    vendor_name: "Vendor",
                  },
                  error: null,
                })),
              })),
            })),
            delete: vi.fn(() => ({
              eq: vi.fn(async () => ({ error: null })),
            })),
          })),
        },
      } as never,
      error: null,
    });

    const response = await DELETE(
      new Request("http://localhost/api/vendor-rules/vr-1", {
        method: "DELETE",
      }) as never,
      { params: Promise.resolve({ id: "vr-1" }) }
    );

    expect(response.status).toBe(200);
    expect(mockedAssertRole).toHaveBeenCalledWith(
      expect.objectContaining({ role: "manager" }),
      ["admin", "manager"]
    );
    expect(mockedWriteAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "vendor_rule_deleted",
      })
    );
  });
});
