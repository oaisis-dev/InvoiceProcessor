import { describe, expect, it, vi, beforeEach } from "vitest";
import { GET, PUT } from "./route";

const mockAuth = vi.fn();
const mockCreateServerClient = vi.fn();

vi.mock("@clerk/nextjs/server", () => ({
  auth: (...args: unknown[]) => mockAuth(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: (...args: unknown[]) => mockCreateServerClient(...args),
}));

type QueryResult<T> = {
  data: T;
  error: { message: string; code?: string } | null;
};

function createUsersBuilder(result: QueryResult<{ org_id: string } | null>) {
  const builder: Record<string, unknown> = {};
  builder.select = vi.fn(() => builder);
  builder.eq = vi.fn(() => builder);
  builder.single = vi.fn(async () => result);
  return builder;
}

function createLocationsBuilder(
  result: QueryResult<Array<{ id: string; name: string; is_active: boolean }>>
) {
  const builder: Record<string, unknown> = {};
  builder.select = vi.fn(() => builder);
  builder.eq = vi.fn(() => builder);
  builder.order = vi.fn(async () => result);
  return builder;
}

function createOrganizationsBuilder(options: {
  fetchResult: QueryResult<Record<string, unknown> | null>;
  updateResult?: QueryResult<Record<string, unknown> | null>;
}) {
  let mode: "fetch" | "update" = "fetch";
  let updatedPayload: Record<string, unknown> | null = null;
  const builder: Record<string, unknown> = {};
  builder.select = vi.fn(() => builder);
  builder.eq = vi.fn(() => builder);
  builder.update = vi.fn((payload: Record<string, unknown>) => {
    mode = "update";
    updatedPayload = payload;
    return builder;
  });
  builder.single = vi.fn(async () => {
    if (mode === "update") {
      return (
        options.updateResult ?? {
          data: null,
          error: { message: "missing update result" },
        }
      );
    }
    return options.fetchResult;
  });

  return {
    builder,
    getUpdatedPayload: () => updatedPayload,
  };
}

function setupSupabaseMocks(options?: {
  user?: QueryResult<{ org_id: string } | null>;
  organization?: QueryResult<Record<string, unknown> | null>;
  locations?: QueryResult<Array<{ id: string; name: string; is_active: boolean }>>;
  updatedOrganization?: QueryResult<Record<string, unknown> | null>;
}) {
  const usersBuilder = createUsersBuilder(
    options?.user ?? { data: { org_id: "org-1" }, error: null }
  );
  const organizationsBuilderState = createOrganizationsBuilder({
    fetchResult: options?.organization ?? {
      data: {
        id: "org-1",
        name: "OAISIS",
        slug: "oaisis",
        logo_url: null,
        settings: {},
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
      error: null,
    },
    updateResult: options?.updatedOrganization ?? {
      data: {
        id: "org-1",
        name: "Updated Org",
        slug: "oaisis",
        logo_url: null,
        settings: {
          export_routing: {
            mode: "org_wide",
            org_default_destination: "gsheets://main",
            location_overrides: {},
          },
        },
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
      error: null,
    },
  });
  const locationsBuilder = createLocationsBuilder(
    options?.locations ?? {
      data: [
        { id: "loc-1", name: "Downtown", is_active: true },
        { id: "loc-2", name: "Airport", is_active: false },
      ],
      error: null,
    }
  );

  const supabase = {
    from: vi.fn((table: string) => {
      if (table === "users") return usersBuilder;
      if (table === "organizations") return organizationsBuilderState.builder;
      if (table === "locations") return locationsBuilder;
      throw new Error(`Unexpected table in test: ${table}`);
    }),
  };

  mockCreateServerClient.mockResolvedValue(supabase);

  return {
    organizationsBuilderState,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ userId: "test_user_id" });
});

describe("/api/settings GET", () => {
  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue({ userId: null });

    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("returns 403 when user is missing", async () => {
    setupSupabaseMocks({
      user: { data: null, error: { message: "not found" } },
    });

    const res = await GET();
    expect(res.status).toBe(403);
  });

  it("returns normalized organization settings with locations", async () => {
    setupSupabaseMocks({
      organization: {
        data: {
          id: "org-1",
          name: "OAISIS",
          slug: "oaisis",
          logo_url: null,
          settings: {},
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
        },
        error: null,
      },
    });

    const res = await GET();
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.organization.name).toBe("OAISIS");
    expect(body.organization.settings.export_routing.mode).toBe("org_wide");
    expect(body.locations).toHaveLength(2);
  });
});

describe("/api/settings PUT", () => {
  it("returns 400 for invalid JSON body", async () => {
    setupSupabaseMocks();

    const req = new Request("http://localhost/api/settings", {
      method: "PUT",
      body: "{invalid json",
      headers: { "Content-Type": "application/json" },
    });
    const res = await PUT(req as never);
    expect(res.status).toBe(400);
  });

  it("returns 400 for invalid export routing config", async () => {
    setupSupabaseMocks();

    const req = new Request("http://localhost/api/settings", {
      method: "PUT",
      body: JSON.stringify({
        settings: {
          export_routing: {
            mode: "per_location",
            org_default_destination: "",
            location_overrides: {
              "loc-1": "gsheets://downtown",
              "unknown-loc": "gsheets://unknown",
            },
          },
        },
      }),
      headers: { "Content-Type": "application/json" },
    });

    const res = await PUT(req as never);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.message).toBe("Invalid export routing configuration");
    expect(body.error.details.length).toBeGreaterThan(0);
  });

  it("persists updates and returns updated payload", async () => {
    const { organizationsBuilderState } = setupSupabaseMocks();

    const req = new Request("http://localhost/api/settings", {
      method: "PUT",
      body: JSON.stringify({
        name: "Updated Org",
        settings: {
          export_routing: {
            mode: "per_location",
            org_default_destination: "gsheets://main",
            location_overrides: {
              "loc-1": "gsheets://downtown",
            },
          },
        },
      }),
      headers: { "Content-Type": "application/json" },
    });

    const res = await PUT(req as never);
    expect(res.status).toBe(200);

    expect(organizationsBuilderState.getUpdatedPayload()).toEqual(
      expect.objectContaining({
        name: "Updated Org",
        settings: expect.objectContaining({
          export_routing: {
            mode: "per_location",
            org_default_destination: "gsheets://main",
            location_overrides: {
              "loc-1": "gsheets://downtown",
            },
          },
        }),
      })
    );

    const body = await res.json();
    expect(body.organization.name).toBe("Updated Org");
    expect(body.locations).toHaveLength(2);
  });

  it("accepts override keys for inactive org locations", async () => {
    const { organizationsBuilderState } = setupSupabaseMocks();

    const req = new Request("http://localhost/api/settings", {
      method: "PUT",
      body: JSON.stringify({
        settings: {
          export_routing: {
            mode: "per_location",
            org_default_destination: "gsheets://main",
            location_overrides: {
              "loc-2": "gsheets://airport",
            },
          },
        },
      }),
      headers: { "Content-Type": "application/json" },
    });

    const res = await PUT(req as never);
    expect(res.status).toBe(200);
    expect(organizationsBuilderState.getUpdatedPayload()).toEqual(
      expect.objectContaining({
        settings: expect.objectContaining({
          export_routing: expect.objectContaining({
            location_overrides: {
              "loc-2": "gsheets://airport",
            },
          }),
        }),
      })
    );
  });
});
