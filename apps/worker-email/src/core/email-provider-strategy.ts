/**
 * Provider registry pattern.
 *
 * Given an email-account record (provider type + credentials), this module
 * returns the correct EmailClient adapter so the worker does not need to
 * know which provider it is talking to.
 */

import type { EmailClient } from "../ports/email-client.js";
import { GmailApiClient } from "../adapters/gmail-api.js";
import { MicrosoftGraphClient } from "../adapters/microsoft-graph.js";
import { ImapEmailClient } from "../adapters/imap-email.js";

export type ProviderType = "gmail" | "outlook" | "imap";

export interface AccountCredentials {
  provider: ProviderType;
  accessToken?: string;
  refreshToken?: string;
  expiryDate?: string;
  /** IMAP-only fields */
  imapHost?: string;
  imapPort?: number;
  imapTls?: boolean;
  imapUser?: string;
  imapPassword?: string;
}

/**
 * Build the appropriate EmailClient for the given account.
 */
export function createEmailClient(account: AccountCredentials): EmailClient {
  switch (account.provider) {
    case "gmail":
      return new GmailApiClient({
        accessToken: account.accessToken ?? "",
        refreshToken: account.refreshToken ?? "",
        expiryDate: account.expiryDate,
      });
    case "outlook":
      return new MicrosoftGraphClient({
        accessToken: account.accessToken ?? "",
        refreshToken: account.refreshToken ?? "",
        expiryDate: account.expiryDate,
      });
    case "imap":
      return new ImapEmailClient({
        host: account.imapHost ?? "",
        port: account.imapPort ?? 993,
        secure: account.imapTls ?? true,
        user: account.imapUser ?? "",
        password: account.imapPassword ?? "",
      });
    default:
      throw new Error(`Unsupported email provider: ${account.provider}`);
  }
}
