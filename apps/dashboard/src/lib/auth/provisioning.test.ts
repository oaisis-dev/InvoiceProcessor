import { beforeEach, describe, expect, it, vi } from "vitest";
import { linkExistingUserIdentity } from "./provisioning";

function createUsersBuilder(result: { data: unknown; error: unknown }) {
  const builder: Record<string, ReturnType<typeof vi.fn>> = {};
  builder.select = vi.fn(() => builder);
  builder.ilike = vi.fn(() => builder);
  builder.maybeSingle = vi.fn(async () => result);
  builder.update = vi.fn(() => builder);
  builder.eq = vi.fn(async () => ({ error: null }));
  return builder;
}

describe("linkExistingUserIdentity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("refuses to relink a user that already belongs to another Clerk identity", async () => {
    const usersBuilder = createUsersBuilder({
      data: {
        id: "user-1",
        org_id: "org-1",
        role: "admin",
        is_active: true,
        external_id: "clerk-existing",
        clerk_dev_id: "clerk-existing",
        clerk_prod_id: null,
      },
      error: null,
    });

    const result = await linkExistingUserIdentity(
      {
        from: vi.fn(() => usersBuilder),
      } as never,
      {
        email: "owner@example.com",
        displayName: "Owner",
        clerkUserId: "clerk-new",
        identityColumn: "clerk_dev_id",
      }
    );

    expect(result).toEqual({
      userId: null,
      orgId: null,
      role: null,
      error: "Existing user is already linked to another Clerk account.",
    });
    expect(usersBuilder.update).not.toHaveBeenCalled();
  });

  it("re-links across Clerk environments when another identity column already matches the same Clerk user", async () => {
    // Same human signing in to staging (writes clerk_prod_id) when they
    // were previously provisioned under local dev (clerk_dev_id). The
    // staging clerk_prod_id column holds a stale value from a different
    // Clerk instance, but external_id already matches — proves identity.
    const membershipsBuilder: Record<string, ReturnType<typeof vi.fn>> = {};
    membershipsBuilder.upsert = vi.fn(async () => ({ error: null }));

    const usersBuilder = createUsersBuilder({
      data: {
        id: "user-1",
        org_id: "org-1",
        role: "admin",
        is_active: true,
        external_id: "clerk-current",
        clerk_dev_id: "clerk-current",
        clerk_prod_id: "clerk-stale-from-other-env",
      },
      error: null,
    });

    const supabase = {
      from: vi.fn((table: string) =>
        table === "user_organization_memberships" ? membershipsBuilder : usersBuilder
      ),
    };

    const result = await linkExistingUserIdentity(supabase as never, {
      email: "owner@example.com",
      displayName: "Owner",
      clerkUserId: "clerk-current",
      identityColumn: "clerk_prod_id",
    });

    expect(result).toEqual({
      userId: "user-1",
      orgId: "org-1",
      role: "admin",
      error: null,
    });
    expect(usersBuilder.update).toHaveBeenCalled();
  });
});
