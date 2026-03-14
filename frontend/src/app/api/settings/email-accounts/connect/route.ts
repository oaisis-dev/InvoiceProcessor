import { NextRequest, NextResponse } from "next/server";
import { assertRole, requireAuthContext } from "@/lib/authz";
import { getDefaultLocationForOrg } from "@/lib/default-location";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_SCOPE =
  "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/userinfo.email";

function getGoogleOAuthConfig() {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.VERCEL_URL;

  if (!clientId) {
    return { error: "GOOGLE_OAUTH_CLIENT_ID is not configured" };
  }
  if (!appUrl) {
    return { error: "NEXT_PUBLIC_APP_URL is not configured" };
  }

  const redirectUri = `${appUrl.replace(/\/$/, "")}/api/settings/email-accounts/callback`;
  return { clientId, redirectUri, error: null };
}

/**
 * POST /api/settings/email-accounts/connect?provider=google&location_id=<uuid>
 * Returns the OAuth authorization URL the frontend should redirect to.
 * Admin only.
 */
export async function POST(request: NextRequest) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  const roleError = assertRole(context, ["admin"]);
  if (roleError) return roleError;

  const { searchParams } = new URL(request.url);
  const provider = searchParams.get("provider");
  const locationId = searchParams.get("location_id") || null;

  if (provider !== "google") {
    return NextResponse.json(
      { error: { message: "Only 'google' provider is currently supported" } },
      { status: 400 }
    );
  }

  const { data: existingAccount, error: existingAccountError } = await context.supabase
    .from("email_accounts")
    .select("id, email_address, is_active")
    .eq("org_id", context.orgId)
    .order("is_active", { ascending: false })
    .order("updated_at", { ascending: false })
    .order("created_at", { ascending: false })
    .maybeSingle();

  if (existingAccountError) {
    return NextResponse.json(
      { error: { message: `Failed to inspect current inbox: ${existingAccountError.message}` } },
      { status: 500 }
    );
  }

  if (existingAccount) {
    return NextResponse.json(
      {
        error: {
          code: "ACTIVE_INBOX_EXISTS",
          message: `Disconnect ${existingAccount.email_address} before connecting a different inbox.`,
        },
      },
      { status: 409 }
    );
  }

  let defaultLocation;
  try {
    defaultLocation = await getDefaultLocationForOrg(context.supabase, context.orgId);
  } catch (error) {
    return NextResponse.json(
      {
        error: {
          message:
            error instanceof Error ? error.message : "Failed to load default location.",
        },
      },
      { status: 500 }
    );
  }

  if (locationId && locationId !== defaultLocation.id) {
    return NextResponse.json(
      {
        error: {
          message:
            "The inbox must stay attached to the workspace default location.",
        },
      },
      { status: 400 }
    );
  }

  const config = getGoogleOAuthConfig();
  if (config.error) {
    return NextResponse.json(
      { error: { message: config.error } },
      { status: 500 }
    );
  }

  // Encode state so the callback can associate the token with the right org/location
  const state = Buffer.from(
    JSON.stringify({
      org_id: context.orgId,
      location_id: defaultLocation.id,
      provider,
      user_id: context.appUserId,
    })
  ).toString("base64url");

  const params = new URLSearchParams({
    client_id: config.clientId!,
    redirect_uri: config.redirectUri!,
    response_type: "code",
    scope: GOOGLE_SCOPE,
    access_type: "offline",
    prompt: "consent",
    state,
  });

  return NextResponse.json({
    authorization_url: `${GOOGLE_AUTH_URL}?${params.toString()}`,
  });
}
