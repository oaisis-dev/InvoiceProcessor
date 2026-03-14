import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(),
}));

vi.mock("@/lib/crypto", () => ({
  encryptToken: vi.fn((value: string) => `encrypted:${value}`),
}));

vi.mock("@/lib/default-location", () => ({
  getDefaultLocationForOrg: vi.fn(),
  syncDefaultLocationInboxEmail: vi.fn(),
}));

import { createAdminClient } from "@/lib/supabase/admin";
import {
  getDefaultLocationForOrg,
  syncDefaultLocationInboxEmail,
} from "@/lib/default-location";
import { GET } from "./route";

const mockedCreateAdminClient = vi.mocked(createAdminClient);
const mockedGetDefaultLocationForOrg = vi.mocked(getDefaultLocationForOrg);
const mockedSyncDefaultLocationInboxEmail = vi.mocked(syncDefaultLocationInboxEmail);

function createEmailAccountsBuilder(options: {
  activeAccount?: unknown;
  upsertError?: unknown;
}) {
  const builder: Record<string, ReturnType<typeof vi.fn>> = {};
  let mode: "select" | "upsert" = "select";
  builder.select = vi.fn(() => builder);
  builder.eq = vi.fn(() => builder);
  builder.order = vi.fn(() => builder);
  builder.maybeSingle = vi.fn(async () => ({
    data: options.activeAccount ?? null,
    error: null,
  }));
  builder.upsert = vi.fn(async () => {
    mode = "upsert";
    return { error: options.upsertError ?? null };
  });
  builder._mode = mode;
  return builder;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn());
  process.env.GOOGLE_OAUTH_CLIENT_ID = "google-client-id";
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = "google-client-secret";
  process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
  process.env.EMAIL_TOKEN_ENCRYPTION_KEY = "test-encryption-key";

  mockedGetDefaultLocationForOrg.mockResolvedValue({
    id: "loc-default",
    org_id: "org-1",
    name: "Main",
    is_default: true,
  } as never);
  mockedSyncDefaultLocationInboxEmail.mockResolvedValue(undefined as never);
});

describe("GET /api/settings/email-accounts/callback", () => {
  it("redirects with a clear error when another inbox is already active", async () => {
    const emailAccounts = createEmailAccountsBuilder({
      activeAccount: { id: "acct-1", email_address: "billing@example.com" },
    });

    mockedCreateAdminClient.mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "email_accounts") return emailAccounts;
        throw new Error(`Unexpected table ${table}`);
      }),
    } as never);

    vi.mocked(fetch)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: "access",
          refresh_token: "refresh",
          expires_in: 3600,
        }),
      } as never)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ email: "new@example.com" }),
      } as never);

    const state = Buffer.from(
      JSON.stringify({
        org_id: "org-1",
        location_id: "loc-default",
        provider: "google",
        user_id: "user-1",
      })
    ).toString("base64url");

    const response = await GET(
      new Request(
        `http://localhost/api/settings/email-accounts/callback?code=test-code&state=${state}`
      ) as never
    );

    expect(response.status).toBe(307);
    const redirectUrl = response.headers.get("location");
    expect(redirectUrl).toContain("error=active_inbox_exists");
    expect(redirectUrl).toContain("existing_email=billing%40example.com");
  });

  it("redirects with a clear error when another inbox exists but is paused", async () => {
    const emailAccounts = createEmailAccountsBuilder({
      activeAccount: {
        id: "acct-1",
        email_address: "billing@example.com",
        is_active: false,
      },
    });

    mockedCreateAdminClient.mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "email_accounts") return emailAccounts;
        throw new Error(`Unexpected table ${table}`);
      }),
    } as never);

    vi.mocked(fetch)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: "access",
          refresh_token: "refresh",
          expires_in: 3600,
        }),
      } as never)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ email: "new@example.com" }),
      } as never);

    const state = Buffer.from(
      JSON.stringify({
        org_id: "org-1",
        location_id: "loc-default",
        provider: "google",
        user_id: "user-1",
      })
    ).toString("base64url");

    const response = await GET(
      new Request(
        `http://localhost/api/settings/email-accounts/callback?code=test-code&state=${state}`
      ) as never
    );

    expect(response.status).toBe(307);
    const redirectUrl = response.headers.get("location");
    expect(redirectUrl).toContain("error=active_inbox_exists");
    expect(redirectUrl).toContain("existing_email=billing%40example.com");
  });

  it("stores the inbox against the default location and syncs intake_email", async () => {
    const emailAccounts = createEmailAccountsBuilder({
      activeAccount: null,
    });
    const locations = {
      update: vi.fn(() => locations),
      eq: vi.fn(async () => ({ error: null })),
    };

    mockedCreateAdminClient.mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "email_accounts") return emailAccounts;
        if (table === "locations") return locations;
        throw new Error(`Unexpected table ${table}`);
      }),
    } as never);

    vi.mocked(fetch)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: "access",
          refresh_token: "refresh",
          expires_in: 3600,
        }),
      } as never)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ email: "billing@example.com" }),
      } as never);

    const state = Buffer.from(
      JSON.stringify({
        org_id: "org-1",
        location_id: null,
        provider: "google",
        user_id: "user-1",
      })
    ).toString("base64url");

    const response = await GET(
      new Request(
        `http://localhost/api/settings/email-accounts/callback?code=test-code&state=${state}`
      ) as never
    );

    expect(response.status).toBe(307);
    expect(emailAccounts.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        org_id: "org-1",
        location_id: "loc-default",
        email_address: "billing@example.com",
      }),
      { onConflict: "org_id,email_address" }
    );
    expect(mockedSyncDefaultLocationInboxEmail).toHaveBeenCalledWith(
      expect.anything(),
      "loc-default",
      "billing@example.com"
    );
  });
});
