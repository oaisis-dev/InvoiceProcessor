import "server-only";

import {
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

export type EmailProvider = "google" | "microsoft";

type OAuthStatePayload = {
  org_id: string;
  location_id: string | null;
  provider: EmailProvider;
  app_user_id: string;
  clerk_user_id: string;
  issued_at: string;
  expires_at: string;
  nonce: string;
};

type ProviderConfig = {
  provider: EmailProvider;
  label: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  authorizationUrl: string;
  tokenUrl: string;
  scopes: string[];
  authorizationParams?: Record<string, string>;
};

export type OAuthTokenResult = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: string | null;
  scope: string | null;
  idToken: string | null;
};

export type MailboxIdentity = {
  emailAddress: string;
  providerAccountId: string | null;
  metadata: Record<string, unknown>;
};

export type MailboxVerificationResult = {
  status: "verified" | "failed";
  message: string;
  verifiedAt: string;
};

const EMPTY_INBOX_MESSAGE =
  "Inbox is empty. Send a test email to this inbox and run Test connection again.";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";
const GOOGLE_GMAIL_PROFILE_URL =
  "https://gmail.googleapis.com/gmail/v1/users/me/profile";
const GOOGLE_GMAIL_MESSAGES_URL =
  "https://gmail.googleapis.com/gmail/v1/users/me/messages";

const MICROSOFT_GRAPH_BASE_URL = "https://graph.microsoft.com/v1.0";
const MICROSOFT_GRAPH_ME_URL =
  `${MICROSOFT_GRAPH_BASE_URL}/me?$select=id,displayName,mail,userPrincipalName`;
const MICROSOFT_GRAPH_MESSAGES_URL =
  `${MICROSOFT_GRAPH_BASE_URL}/me/mailFolders/inbox/messages`;

const EMAIL_OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const TOKEN_EXPIRY_BUFFER_MS = 5 * 60 * 1000;

function getAppUrl() {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.VERCEL_URL;
  if (!appUrl) {
    throw new Error("NEXT_PUBLIC_APP_URL is not configured");
  }
  return appUrl.replace(/\/$/, "");
}

function getEmailOAuthStateKey() {
  const keyHex =
    process.env.EMAIL_OAUTH_STATE_SIGNING_KEY ||
    process.env.EMAIL_TOKEN_ENCRYPTION_KEY;

  if (!keyHex) {
    throw new Error(
      "EMAIL_OAUTH_STATE_SIGNING_KEY or EMAIL_TOKEN_ENCRYPTION_KEY is required"
    );
  }

  const key = Buffer.from(keyHex, "hex");
  if (key.length !== 32) {
    throw new Error("OAuth state signing key must be 32 bytes (64 hex chars)");
  }

  return key;
}

function signState(encodedPayload: string) {
  return createHmac("sha256", getEmailOAuthStateKey())
    .update(encodedPayload)
    .digest("base64url");
}

async function fetchJson<T>(
  input: string,
  init: RequestInit & { providerLabel: string; operation: string }
) {
  const response = await fetch(input, init);
  if (!response.ok) {
    const body = await response.text();
    throw new Error(
      `${init.providerLabel} ${init.operation} failed (${response.status}): ${body || "empty response"}`
    );
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

function getMicrosoftTenantId() {
  return process.env.MICROSOFT_OAUTH_TENANT_ID || "common";
}

export function getEmailProviderConfig(provider: EmailProvider): ProviderConfig {
  const redirectUri = `${getAppUrl()}/api/settings/email-accounts/callback`;

  if (provider === "google") {
    const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
      throw new Error(
        "GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET must be configured"
      );
    }

    return {
      provider,
      label: "Google",
      clientId,
      clientSecret,
      redirectUri,
      authorizationUrl: GOOGLE_AUTH_URL,
      tokenUrl: GOOGLE_TOKEN_URL,
      scopes: [
        "https://www.googleapis.com/auth/gmail.modify",
        "https://www.googleapis.com/auth/userinfo.email",
      ],
      authorizationParams: {
        access_type: "offline",
        prompt: "consent",
      },
    };
  }

  const clientId = process.env.MICROSOFT_OAUTH_CLIENT_ID;
  const clientSecret = process.env.MICROSOFT_OAUTH_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error(
      "MICROSOFT_OAUTH_CLIENT_ID and MICROSOFT_OAUTH_CLIENT_SECRET must be configured"
    );
  }

  const tenantId = getMicrosoftTenantId();

  return {
    provider,
    label: "Microsoft",
    clientId,
    clientSecret,
    redirectUri,
    authorizationUrl: `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize`,
    tokenUrl: `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
    scopes: [
      "offline_access",
      "openid",
      "profile",
      "email",
      "https://graph.microsoft.com/User.Read",
      "https://graph.microsoft.com/Mail.ReadWrite",
    ],
  };
}

export function createEmailOAuthState(
  input: Omit<OAuthStatePayload, "issued_at" | "expires_at" | "nonce">
) {
  const now = Date.now();
  const payload: OAuthStatePayload = {
    ...input,
    issued_at: new Date(now).toISOString(),
    expires_at: new Date(now + EMAIL_OAUTH_STATE_TTL_MS).toISOString(),
    nonce: randomBytes(12).toString("base64url"),
  };

  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${encodedPayload}.${signState(encodedPayload)}`;
}

export function parseEmailOAuthState(stateParam: string | null) {
  if (!stateParam) {
    return null;
  }

  const [encodedPayload, signature] = stateParam.split(".");
  if (!encodedPayload || !signature) {
    return null;
  }

  const expectedSignature = signState(encodedPayload);
  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expectedSignature);
  if (
    signatureBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(signatureBuffer, expectedBuffer)
  ) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf-8")
    ) as OAuthStatePayload;

    if (new Date(payload.expires_at).getTime() <= Date.now()) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

export function buildProviderAuthorizationUrl(
  provider: EmailProvider,
  state: string
) {
  const config = getEmailProviderConfig(provider);
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: config.scopes.join(" "),
    state,
  });

  for (const [key, value] of Object.entries(config.authorizationParams ?? {})) {
    params.set(key, value);
  }

  return `${config.authorizationUrl}?${params.toString()}`;
}

export async function exchangeAuthorizationCode(
  provider: EmailProvider,
  code: string
) {
  const config = getEmailProviderConfig(provider);
  const tokenResponse = await fetchJson<Record<string, unknown>>(config.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: "authorization_code",
    }),
    providerLabel: config.label,
    operation: "token exchange",
  });

  const accessToken = tokenResponse.access_token;
  if (typeof accessToken !== "string") {
    throw new Error(`${config.label} token exchange did not return an access token`);
  }

  return {
    accessToken,
    refreshToken:
      typeof tokenResponse.refresh_token === "string"
        ? tokenResponse.refresh_token
        : "",
    expiresIn:
      typeof tokenResponse.expires_in === "number" ? tokenResponse.expires_in : 3600,
    tokenType:
      typeof tokenResponse.token_type === "string" ? tokenResponse.token_type : null,
    scope: typeof tokenResponse.scope === "string" ? tokenResponse.scope : null,
    idToken:
      typeof tokenResponse.id_token === "string" ? tokenResponse.id_token : null,
  } satisfies OAuthTokenResult;
}

export async function refreshAccessToken(
  provider: EmailProvider,
  refreshToken: string
) {
  const config = getEmailProviderConfig(provider);
  const tokenResponse = await fetchJson<Record<string, unknown>>(config.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
    }),
    providerLabel: config.label,
    operation: "token refresh",
  });

  const accessToken = tokenResponse.access_token;
  if (typeof accessToken !== "string") {
    throw new Error(`${config.label} token refresh did not return an access token`);
  }

  return {
    accessToken,
    refreshToken:
      typeof tokenResponse.refresh_token === "string"
        ? tokenResponse.refresh_token
        : refreshToken,
    expiresIn:
      typeof tokenResponse.expires_in === "number" ? tokenResponse.expires_in : 3600,
    tokenType:
      typeof tokenResponse.token_type === "string" ? tokenResponse.token_type : null,
    scope: typeof tokenResponse.scope === "string" ? tokenResponse.scope : null,
    idToken:
      typeof tokenResponse.id_token === "string" ? tokenResponse.id_token : null,
  } satisfies OAuthTokenResult;
}

export async function fetchMailboxIdentity(
  provider: EmailProvider,
  accessToken: string
) {
  if (provider === "google") {
    const userInfo = await fetchJson<{ email?: string; id?: string }>(
      GOOGLE_USERINFO_URL,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        providerLabel: "Google",
        operation: "mailbox profile lookup",
      }
    );

    if (!userInfo.email) {
      throw new Error("Google mailbox profile did not return an email address");
    }

    return {
      emailAddress: userInfo.email,
      providerAccountId: typeof userInfo.id === "string" ? userInfo.id : null,
      metadata: {},
    } satisfies MailboxIdentity;
  }

  const graphProfile = await fetchJson<{
    id?: string;
    displayName?: string;
    mail?: string | null;
    userPrincipalName?: string;
  }>(MICROSOFT_GRAPH_ME_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
    providerLabel: "Microsoft",
    operation: "mailbox profile lookup",
  });

  const emailAddress = graphProfile.mail || graphProfile.userPrincipalName;
  if (!emailAddress) {
    throw new Error("Microsoft mailbox profile did not return an email address");
  }

  return {
    emailAddress,
    providerAccountId: typeof graphProfile.id === "string" ? graphProfile.id : null,
    metadata: {
      display_name:
        typeof graphProfile.displayName === "string" ? graphProfile.displayName : null,
      user_principal_name:
        typeof graphProfile.userPrincipalName === "string"
          ? graphProfile.userPrincipalName
          : null,
    },
  } satisfies MailboxIdentity;
}

export async function verifyMailboxAccess(
  provider: EmailProvider,
  accessToken: string
) {
  const verifiedAt = new Date().toISOString();

  if (provider === "google") {
    await fetchJson(GOOGLE_GMAIL_PROFILE_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
      providerLabel: "Google",
      operation: "mailbox profile verification",
    });

    const messageList = await fetchJson<{
      messages?: Array<{ id: string }>;
    }>(`${GOOGLE_GMAIL_MESSAGES_URL}?maxResults=1&fields=messages/id`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      providerLabel: "Google",
      operation: "mailbox read verification",
    });

    const firstMessageId = messageList.messages?.[0]?.id ?? null;
    if (!firstMessageId) {
      return {
        status: "failed",
        message: EMPTY_INBOX_MESSAGE,
        verifiedAt,
      } satisfies MailboxVerificationResult;
    }

    const message = await fetchJson<{ labelIds?: string[] }>(
      `${GOOGLE_GMAIL_MESSAGES_URL}/${firstMessageId}?format=minimal`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        providerLabel: "Google",
        operation: "mailbox modify verification preload",
      }
    );

    const existingLabel = message.labelIds?.[0] ?? null;
    if (!existingLabel) {
      return {
        status: "failed",
        message: EMPTY_INBOX_MESSAGE,
        verifiedAt,
      } satisfies MailboxVerificationResult;
    }

    await fetchJson(
      `${GOOGLE_GMAIL_MESSAGES_URL}/${firstMessageId}/modify`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          addLabelIds: [existingLabel],
          removeLabelIds: [],
        }),
        providerLabel: "Google",
        operation: "mailbox modify verification",
      }
    );

    return {
      status: "verified",
      message: "Mailbox access verified successfully.",
      verifiedAt,
    } satisfies MailboxVerificationResult;
  }

  const messageList = await fetchJson<{
    value?: Array<{ id?: string; isRead?: boolean | null }>;
  }>(`${MICROSOFT_GRAPH_MESSAGES_URL}?%24top=1&%24select=id,isRead,subject`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    providerLabel: "Microsoft",
    operation: "mailbox read verification",
  });

  const firstMessage = messageList.value?.[0];
  if (!firstMessage?.id) {
    return {
      status: "failed",
      message: EMPTY_INBOX_MESSAGE,
      verifiedAt,
    } satisfies MailboxVerificationResult;
  }

  await fetchJson(`${MICROSOFT_GRAPH_BASE_URL}/me/messages/${firstMessage.id}`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      isRead: firstMessage.isRead ?? false,
    }),
    providerLabel: "Microsoft",
    operation: "mailbox modify verification",
  });

  return {
    status: "verified",
    message: "Mailbox access verified successfully.",
    verifiedAt,
  } satisfies MailboxVerificationResult;
}

export function shouldRefreshAccessToken(tokenExpiresAt: string | null) {
  if (!tokenExpiresAt) {
    return true;
  }

  const expiresAt = Date.parse(tokenExpiresAt);
  if (Number.isNaN(expiresAt)) {
    return true;
  }

  return expiresAt - TOKEN_EXPIRY_BUFFER_MS <= Date.now();
}
