import { NextRequest, NextResponse } from "next/server";
import { assertRole, requireAuthContext } from "@/lib/authz";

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

  // Validate location belongs to org if provided
  if (locationId) {
    const { data: location, error: locError } = await context.supabase
      .from("locations")
      .select("id")
      .eq("id", locationId)
      .eq("org_id", context.orgId)
      .maybeSingle();

    if (locError || !location) {
      return NextResponse.json(
        { error: { message: "Invalid location_id for this organization" } },
        { status: 400 }
      );
    }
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
      location_id: locationId,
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
