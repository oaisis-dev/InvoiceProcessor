import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
  clerkClient: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(),
}));

vi.mock("@/lib/provisioning", () => ({
  buildDisplayName: vi.fn(),
  configureProvisionedWorkspace: vi.fn(),
  getIdentityColumnFromEnv: vi.fn(),
  linkExistingUserIdentity: vi.fn(),
  normalizeWorkspaceName: vi.fn((value: string) => value.trim()),
  provisionNewAccount: vi.fn(),
}));

vi.mock("@/lib/organization-members", () => ({
  listPendingInvitationsForEmail: vi.fn(),
}));

vi.mock("@/lib/audit-log", () => ({
  writeAuditLog: vi.fn(),
}));

import { auth, clerkClient } from "@clerk/nextjs/server";
import { writeAuditLog } from "@/lib/audit-log";
import { listPendingInvitationsForEmail } from "@/lib/organization-members";
import {
  buildDisplayName,
  configureProvisionedWorkspace,
  getIdentityColumnFromEnv,
  linkExistingUserIdentity,
  provisionNewAccount,
} from "@/lib/provisioning";
import { createAdminClient } from "@/lib/supabase/admin";
import { POST } from "./route";

const mockedAuth = vi.mocked(auth);
const mockedClerkClient = vi.mocked(clerkClient);
const mockedWriteAuditLog = vi.mocked(writeAuditLog);
const mockedCreateAdminClient = vi.mocked(createAdminClient);
const mockedBuildDisplayName = vi.mocked(buildDisplayName);
const mockedConfigureProvisionedWorkspace = vi.mocked(configureProvisionedWorkspace);
const mockedGetIdentityColumnFromEnv = vi.mocked(getIdentityColumnFromEnv);
const mockedLinkExistingUserIdentity = vi.mocked(linkExistingUserIdentity);
const mockedProvisionNewAccount = vi.mocked(provisionNewAccount);
const mockedListPendingInvitationsForEmail = vi.mocked(listPendingInvitationsForEmail);

function createUsersLookupBuilder(result: { data: unknown; error: unknown }) {
  const builder: Record<string, ReturnType<typeof vi.fn>> = {};
  builder.select = vi.fn(() => builder);
  builder.or = vi.fn(() => builder);
  builder.maybeSingle = vi.fn(async () => result);
  return builder;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedAuth.mockResolvedValue({ userId: "clerk-user-1" } as never);
  mockedGetIdentityColumnFromEnv.mockReturnValue("clerk_dev_id");
  mockedBuildDisplayName.mockReturnValue("Sachin");
  mockedConfigureProvisionedWorkspace.mockResolvedValue({
    name: "Sachin's Workspace",
    slug: "sachins-workspace",
  });
  mockedProvisionNewAccount.mockResolvedValue({
    orgId: "org-1",
    locationId: "loc-1",
    userId: "user-1",
    error: null,
  });
  mockedListPendingInvitationsForEmail.mockResolvedValue([]);
  mockedWriteAuditLog.mockResolvedValue(undefined);
});

describe("POST /api/auth/onboarding", () => {
  it("creates a self-serve workspace for an unprovisioned user", async () => {
    const updateUserMetadata = vi.fn(async () => ({}));

    mockedCreateAdminClient.mockReturnValue({
      from: vi.fn(() =>
        createUsersLookupBuilder({
          data: null,
          error: null,
        })
      ),
    } as never);
    mockedClerkClient.mockResolvedValue({
      users: {
        getUser: vi.fn(async () => ({
          emailAddresses: [{ emailAddress: "sachin@example.com" }],
          firstName: "Sachin",
          lastName: "M",
        })),
        updateUserMetadata,
      },
    } as never);
    mockedLinkExistingUserIdentity.mockResolvedValue(null);

    const request = new Request("http://localhost/api/auth/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workspaceType: "individual",
        workspaceName: "Sachin's Workspace",
      }),
    });

    const response = await POST(request);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      provisioned: true,
      orgId: "org-1",
      role: "admin",
    });
    expect(mockedProvisionNewAccount).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        email: "sachin@example.com",
        displayName: "Sachin",
      })
    );
    expect(mockedConfigureProvisionedWorkspace).toHaveBeenCalledWith(
      expect.anything(),
      {
        orgId: "org-1",
        workspaceName: "Sachin's Workspace",
        workspaceType: "individual",
      }
    );
    expect(updateUserMetadata).toHaveBeenCalledWith("clerk-user-1", {
      publicMetadata: { org_id: "org-1" },
    });
    expect(mockedWriteAuditLog).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        orgId: "org-1",
        userId: "user-1",
        action: "workspace_created",
      })
    );
    expect(mockedWriteAuditLog).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        orgId: "org-1",
        userId: "user-1",
        action: "onboarding_completed",
      })
    );
  });

  it("still succeeds when onboarding audit logging fails for a new workspace", async () => {
    const updateUserMetadata = vi.fn(async () => ({}));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    mockedCreateAdminClient.mockReturnValue({
      from: vi.fn(() =>
        createUsersLookupBuilder({
          data: null,
          error: null,
        })
      ),
    } as never);
    mockedClerkClient.mockResolvedValue({
      users: {
        getUser: vi.fn(async () => ({
          emailAddresses: [{ emailAddress: "sachin@example.com" }],
          firstName: "Sachin",
          lastName: "M",
        })),
        updateUserMetadata,
      },
    } as never);
    mockedLinkExistingUserIdentity.mockResolvedValue(null);
    mockedWriteAuditLog
      .mockRejectedValueOnce(new Error("audit unavailable"))
      .mockResolvedValueOnce(undefined);

    const request = new Request("http://localhost/api/auth/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workspaceType: "individual",
        workspaceName: "Sachin's Workspace",
      }),
    });

    const response = await POST(request);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      provisioned: true,
      orgId: "org-1",
      role: "admin",
    });
    expect(updateUserMetadata).toHaveBeenCalledWith("clerk-user-1", {
      publicMetadata: { org_id: "org-1" },
    });
    expect(mockedWriteAuditLog).toHaveBeenCalledTimes(2);
    expect(consoleError).toHaveBeenCalledWith(
      "Failed to write onboarding audit log:",
      expect.any(Error)
    );
    consoleError.mockRestore();
  });

  it("returns the existing workspace when the user is already provisioned", async () => {
    const updateUserMetadata = vi.fn(async () => ({}));

    mockedCreateAdminClient.mockReturnValue({
      from: vi.fn(() =>
        createUsersLookupBuilder({
          data: { id: "user-1", org_id: "org-1", role: "admin", is_active: true },
          error: null,
        })
      ),
    } as never);
    mockedClerkClient.mockResolvedValue({
      users: {
        updateUserMetadata,
      },
    } as never);

    const request = new Request("http://localhost/api/auth/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workspaceType: "organization",
        workspaceName: "Example",
      }),
    });

    const response = await POST(request);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      provisioned: true,
      orgId: "org-1",
      role: "admin",
    });
    expect(mockedProvisionNewAccount).not.toHaveBeenCalled();
    expect(mockedConfigureProvisionedWorkspace).toHaveBeenCalledWith(
      expect.anything(),
      {
        orgId: "org-1",
        workspaceName: "Example",
        workspaceType: "organization",
      }
    );
    expect(updateUserMetadata).toHaveBeenCalledWith("clerk-user-1", {
      publicMetadata: { org_id: "org-1" },
    });
    expect(mockedWriteAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        userId: "user-1",
        action: "onboarding_completed",
      })
    );
  });

  it("completes onboarding for a linked existing workspace", async () => {
    const updateUserMetadata = vi.fn(async () => ({}));

    mockedCreateAdminClient.mockReturnValue({
      from: vi.fn(() =>
        createUsersLookupBuilder({
          data: null,
          error: null,
        })
      ),
    } as never);
    mockedClerkClient.mockResolvedValue({
      users: {
        getUser: vi.fn(async () => ({
          emailAddresses: [{ emailAddress: "sachin@example.com" }],
          firstName: "Sachin",
          lastName: "M",
        })),
        updateUserMetadata,
      },
    } as never);
    mockedLinkExistingUserIdentity.mockResolvedValue({
      orgId: "org-1",
      role: "manager",
      userId: "user-2",
    } as never);

    const request = new Request("http://localhost/api/auth/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workspaceType: "individual",
        workspaceName: "Sachin's Workspace",
      }),
    });

    const response = await POST(request);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      provisioned: true,
      orgId: "org-1",
      role: "manager",
    });
    expect(updateUserMetadata).toHaveBeenCalledWith("clerk-user-1", {
      publicMetadata: { org_id: "org-1" },
    });
    expect(mockedProvisionNewAccount).not.toHaveBeenCalled();
    expect(mockedWriteAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        userId: "user-2",
        action: "onboarding_completed",
      })
    );
  });

  it("rejects an empty workspace name", async () => {
    const request = new Request("http://localhost/api/auth/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workspaceType: "individual",
        workspaceName: " ",
      }),
    });

    const response = await POST(request);
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual(
      expect.objectContaining({
        error: expect.objectContaining({
          code: "INVALID_ONBOARDING_PAYLOAD",
        }),
      })
    );
  });

  it("blocks self-serve onboarding when a pending invite exists", async () => {
    mockedCreateAdminClient.mockReturnValue({
      from: vi.fn(() =>
        createUsersLookupBuilder({
          data: null,
          error: null,
        })
      ),
    } as never);
    mockedClerkClient.mockResolvedValue({
      users: {
        getUser: vi.fn(async () => ({
          emailAddresses: [{ emailAddress: "sachin@example.com" }],
          firstName: "Sachin",
          lastName: "M",
        })),
      },
    } as never);
    mockedLinkExistingUserIdentity.mockResolvedValue(null);
    mockedListPendingInvitationsForEmail.mockResolvedValue([
      { id: "invite-1" },
    ] as never);

    const request = new Request("http://localhost/api/auth/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workspaceType: "individual",
        workspaceName: "Sachin's Workspace",
      }),
    });

    const response = await POST(request);
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual(
      expect.objectContaining({
        error: expect.objectContaining({
          code: "INVITE_PENDING_JOIN_REQUIRED",
        }),
      })
    );
    expect(mockedProvisionNewAccount).not.toHaveBeenCalled();
    expect(mockedWriteAuditLog).not.toHaveBeenCalled();
  });
});
