import "server-only";

export {
  buildProviderAuthorizationUrl,
  exchangeAuthorizationCode,
  fetchMailboxIdentity,
  getEmailProviderConfig,
  refreshAccessToken,
  resolveEmailProvider,
  verifyMailboxAccess,
} from "./registry";
export {
  createEmailOAuthState,
  parseEmailOAuthState,
  shouldRefreshAccessToken,
} from "./shared";
export type {
  EmailProvider,
  MailboxIdentity,
  MailboxVerificationResult,
  OAuthTokenResult,
  ProviderConfig,
} from "./types";
