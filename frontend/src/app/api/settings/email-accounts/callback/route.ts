import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { encryptToken } from "@/lib/crypto";
import {
  getDefaultLocationForOrg,
  syncDefaultLocationInboxEmail,
} from "@/lib/default-location";

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL =
  "https://www.googleapis.com/oauth2/v2/userinfo";

type OAuthState = {
  org_id: string;
  location_id: string | null;
  provider: string;
  user_id: string;
};

function parseState(stateParam: string | null): OAuthState | null {
  if (!stateParam) return null;
  try {
    return JSON.parse(
      Buffer.from(stateParam, "base64url").toString("utf-8")
    ) as OAuthState;
  } catch {
    return null;
  }
}

/**
 * GET /api/settings/email-accounts/callback?code=...&state=...
 * Google redirects here after user consent. Exchanges the auth code
 * for tokens, encrypts them, and stores in email_accounts.
 * Redirects the user back to the settings page with a result param.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const stateParam = searchParams.get("state");
  const errorParam = searchParams.get("error");

  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.VERCEL_URL ||
    request.url;
  const settingsUrl = new URL("/settings/email-accounts", baseUrl);

  // User denied consent
  if (errorParam) {
    settingsUrl.searchParams.set("error", errorParam);
    return NextResponse.redirect(settingsUrl);
  }

  if (!code) {
    settingsUrl.searchParams.set("error", "missing_code");
    return NextResponse.redirect(settingsUrl);
  }

  const state = parseState(stateParam);
  if (!state) {
    settingsUrl.searchParams.set("error", "invalid_state");
    return NextResponse.redirect(settingsUrl);
  }

  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.VERCEL_URL;

  if (!clientId || !clientSecret || !appUrl) {
    settingsUrl.searchParams.set("error", "server_config");
    return NextResponse.redirect(settingsUrl);
  }

  const redirectUri = `${appUrl.replace(/\/$/, "")}/api/settings/email-accounts/callback`;

  // --- Exchange authorization code for tokens ---
  let tokenData: {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };

  try {
    const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });

    if (!tokenRes.ok) {
      const body = await tokenRes.text();
      console.error("Google token exchange failed:", body);
      settingsUrl.searchParams.set("error", "token_exchange_failed");
      return NextResponse.redirect(settingsUrl);
    }

    tokenData = await tokenRes.json();
  } catch (err) {
    console.error("Google token exchange error:", err);
    settingsUrl.searchParams.set("error", "token_exchange_failed");
    return NextResponse.redirect(settingsUrl);
  }

  if (!tokenData.refresh_token) {
    settingsUrl.searchParams.set("error", "no_refresh_token");
    return NextResponse.redirect(settingsUrl);
  }

  // --- Fetch user's email address ---
  let emailAddress: string;
  try {
    const userRes = await fetch(GOOGLE_USERINFO_URL, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });

    if (!userRes.ok) {
      settingsUrl.searchParams.set("error", "userinfo_failed");
      return NextResponse.redirect(settingsUrl);
    }

    const userInfo: { email: string } = await userRes.json();
    emailAddress = userInfo.email;
  } catch (err) {
    console.error("Google userinfo error:", err);
    settingsUrl.searchParams.set("error", "userinfo_failed");
    return NextResponse.redirect(settingsUrl);
  }

  // --- Encrypt tokens ---
  const encryptionKey = process.env.EMAIL_TOKEN_ENCRYPTION_KEY;
  if (!encryptionKey) {
    settingsUrl.searchParams.set("error", "server_config");
    return NextResponse.redirect(settingsUrl);
  }

  const accessTokenEncrypted = encryptToken(
    tokenData.access_token,
    encryptionKey
  );
  const refreshTokenEncrypted = encryptToken(
    tokenData.refresh_token,
    encryptionKey
  );

  const tokenExpiresAt = new Date(
    Date.now() + tokenData.expires_in * 1000
  ).toISOString();

  // --- Upsert into email_accounts ---
  const adminSupabase = createAdminClient();

  let defaultLocation;
  try {
    defaultLocation = await getDefaultLocationForOrg(adminSupabase, state.org_id);
  } catch (error) {
    console.error("Failed to load default location:", error);
    settingsUrl.searchParams.set("error", "default_location_missing");
    return NextResponse.redirect(settingsUrl);
  }

  if (state.location_id && state.location_id !== defaultLocation.id) {
    settingsUrl.searchParams.set("error", "invalid_location_scope");
    return NextResponse.redirect(settingsUrl);
  }

  const { data: existingAccount, error: existingAccountError } = await adminSupabase
    .from("email_accounts")
    .select("id, email_address, is_active")
    .eq("org_id", state.org_id)
    .order("is_active", { ascending: false })
    .order("updated_at", { ascending: false })
    .order("created_at", { ascending: false })
    .maybeSingle();

  if (existingAccountError) {
    console.error("Failed to inspect current inbox:", existingAccountError);
    settingsUrl.searchParams.set("error", "save_failed");
    return NextResponse.redirect(settingsUrl);
  }

  if (existingAccount && existingAccount.email_address !== emailAddress) {
    settingsUrl.searchParams.set("error", "active_inbox_exists");
    settingsUrl.searchParams.set("existing_email", existingAccount.email_address);
    return NextResponse.redirect(settingsUrl);
  }

  const { error: upsertError } = await adminSupabase
    .from("email_accounts")
    .upsert(
      {
        org_id: state.org_id,
        location_id: defaultLocation.id,
        provider: state.provider,
        email_address: emailAddress,
        access_token_encrypted: accessTokenEncrypted,
        refresh_token_encrypted: refreshTokenEncrypted,
        token_expires_at: tokenExpiresAt,
        is_active: true,
        last_error: null,
        consecutive_failures: 0,
      },
      { onConflict: "org_id,email_address" }
    );

  if (upsertError) {
    console.error("Failed to save email account:", upsertError);
    if (upsertError.code === "23505") {
      settingsUrl.searchParams.set("error", "active_inbox_exists");
      return NextResponse.redirect(settingsUrl);
    }
    settingsUrl.searchParams.set("error", "save_failed");
    return NextResponse.redirect(settingsUrl);
  }

  try {
    await syncDefaultLocationInboxEmail(
      adminSupabase,
      defaultLocation.id,
      emailAddress
    );
  } catch (error) {
    console.error("Failed to sync default location inbox:", error);
    settingsUrl.searchParams.set("error", "save_failed");
    return NextResponse.redirect(settingsUrl);
  }

  settingsUrl.searchParams.set("success", "connected");
  settingsUrl.searchParams.set("email", emailAddress);
  return NextResponse.redirect(settingsUrl);
}
