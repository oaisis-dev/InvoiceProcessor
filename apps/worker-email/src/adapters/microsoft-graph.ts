/**
 * Microsoft Graph REST API adapter using native `fetch`.
 *
 * Handles OAuth token management with auto-refresh and pagination.
 */

import { config } from "../core/config.js";
import type {
  EmailAttachment,
  EmailClient,
  EmailMessage,
  FetchEmailsOptions,
} from "../ports/email-client.js";

const GRAPH_API_BASE = "https://graph.microsoft.com/v1.0/me";
const TOKEN_EXPIRY_BUFFER_MS = 5 * 60 * 1000;
const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

interface MsGraphOptions {
  accessToken: string;
  refreshToken: string;
  expiryDate?: string;
}

interface MsGraphMessage {
  id: string;
  subject?: string;
  from?: { emailAddress?: { address?: string } };
  receivedDateTime?: string;
  isRead?: boolean;
  hasAttachments?: boolean;
}

interface MsGraphAttachment {
  id: string;
  name: string;
  contentType: string;
  size: number;
  contentBytes?: string;
  "@odata.type"?: string;
}

interface MsGraphPagedResponse<T> {
  value: T[];
  "@odata.nextLink"?: string;
}

interface TokenRefreshResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  token_type: string;
}

export class MicrosoftGraphClient implements EmailClient {
  #accessToken: string;
  #refreshToken: string;
  #expiryDate: number | null;
  #refreshPromise: Promise<void> | null = null;

  constructor(opts: MsGraphOptions) {
    this.#accessToken = opts.accessToken;
    this.#refreshToken = opts.refreshToken;
    this.#expiryDate = opts.expiryDate
      ? new Date(opts.expiryDate).getTime()
      : null;
  }

  // ── token management ───────────────────────────────────────────────

  #isTokenExpiredOrExpiring(): boolean {
    if (!this.#expiryDate) return true;
    return Date.now() >= this.#expiryDate - TOKEN_EXPIRY_BUFFER_MS;
  }

  async #ensureValidToken(): Promise<void> {
    if (this.#isTokenExpiredOrExpiring()) {
      if (this.#refreshPromise) {
        await this.#refreshPromise;
        return;
      }
      this.#refreshPromise = this.#doRefresh();
      try {
        await this.#refreshPromise;
      } finally {
        this.#refreshPromise = null;
      }
    }
  }

  async #doRefresh(): Promise<void> {
    const body = new URLSearchParams({
      client_id: config.outlook.clientId,
      client_secret: config.outlook.clientSecret,
      refresh_token: this.#refreshToken,
      grant_type: "refresh_token",
      scope: "https://graph.microsoft.com/Mail.Read https://graph.microsoft.com/Mail.ReadWrite offline_access",
    });

    const res = await fetch(config.outlook.tokenEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(
        `Outlook token refresh failed: ${res.status} ${text}`,
      );
    }

    const data = (await res.json()) as TokenRefreshResponse;
    this.#accessToken = data.access_token;
    this.#expiryDate = Date.now() + data.expires_in * 1000;
    if (data.refresh_token) {
      this.#refreshToken = data.refresh_token;
    }
  }

  async #authedFetch(url: string, init?: RequestInit): Promise<Response> {
    await this.#ensureValidToken();
    const res = await fetch(url, {
      ...init,
      headers: {
        ...init?.headers,
        Authorization: `Bearer ${this.#accessToken}`,
      },
    });
    if (res.status === 429) {
      const retryAfter = Number(res.headers.get("Retry-After") ?? "5");
      await new Promise((r) => setTimeout(r, retryAfter * 1000));
      return this.#authedFetch(url, init);
    }
    return res;
  }

  // ── EmailClient implementation ─────────────────────────────────────

  async fetchEmails(options: FetchEmailsOptions): Promise<EmailMessage[]> {
    const maxResults = options.maxResults ?? config.maxEmailsPerPoll;

    const filters: string[] = ["hasAttachments eq true"];
    if (options.since) {
      filters.push(`receivedDateTime ge ${options.since.toISOString()}`);
    }
    // receivedDateTime must appear first in $filter when used in $orderby
    const filter = [...filters].reverse().join(" and ");

    const allMessages: MsGraphMessage[] = [];
    let nextLink: string | undefined;
    const maxPages = 3;
    let page = 0;

    const params = new URLSearchParams({
      $filter: filter,
      $select: "id,subject,from,receivedDateTime,isRead,hasAttachments",
      $top: String(Math.min(maxResults, 50)),
      $orderby: "receivedDateTime desc",
    });

    let url: string = `${GRAPH_API_BASE}/messages?${params}`;

    while (page < maxPages && allMessages.length < maxResults) {
      const res = await this.#authedFetch(url);
      if (!res.ok) {
        throw new Error(`MS Graph list messages failed: ${res.status}`);
      }

      const body = (await res.json()) as MsGraphPagedResponse<MsGraphMessage>;
      allMessages.push(...body.value);
      nextLink = body["@odata.nextLink"];
      page++;
      if (!nextLink) break;
      url = nextLink;
    }

    return allMessages.slice(0, maxResults).map((m) => ({
      id: m.id,
      subject: m.subject ?? "(no subject)",
      from: m.from?.emailAddress?.address ?? "",
      date: m.receivedDateTime ? new Date(m.receivedDateTime) : new Date(),
      isRead: m.isRead ?? false,
    }));
  }

  async getAttachments(messageId: string): Promise<EmailAttachment[]> {
    const res = await this.#authedFetch(
      `${GRAPH_API_BASE}/messages/${messageId}/attachments`,
    );
    if (!res.ok) {
      throw new Error(`MS Graph get attachments failed: ${res.status}`);
    }

    const body = (await res.json()) as MsGraphPagedResponse<MsGraphAttachment>;
    const results: EmailAttachment[] = [];
    const maxAtt = config.maxAttachmentsPerEmail;

    for (const att of body.value) {
      if (results.length >= maxAtt) break;

      const mimeType = att.contentType ?? "application/octet-stream";
      const nameLower = att.name?.toLowerCase() ?? "";
      const hasPdfExtension = nameLower.endsWith(".pdf");
      const hasDocxExtension = nameLower.endsWith(".docx");
      const isPdf =
        mimeType === "application/pdf" ||
        (mimeType === "application/octet-stream" && hasPdfExtension);
      const isDocx =
        mimeType === DOCX_MIME_TYPE ||
        (mimeType === "application/octet-stream" && hasDocxExtension);
      const isFileAttachment =
        att["@odata.type"] === "#microsoft.graph.fileAttachment";

      if ((!isPdf && !isDocx) || !isFileAttachment) continue;

      // Fetch individual attachment to get contentBytes if not already present
      let contentBytes = att.contentBytes;
      if (!contentBytes) {
        const fullRes = await this.#authedFetch(
          `${GRAPH_API_BASE}/messages/${messageId}/attachments/${att.id}`,
        );
        if (fullRes.ok) {
          const full = (await fullRes.json()) as MsGraphAttachment;
          contentBytes = full.contentBytes;
        }
      }

      if (contentBytes) {
        // Normalize octet-stream to the real mime based on extension, so
        // downstream (storage / OCR preprocessing) can branch correctly.
        const resolvedMime =
          mimeType === "application/octet-stream"
            ? hasDocxExtension
              ? DOCX_MIME_TYPE
              : "application/pdf"
            : mimeType;
        results.push({
          filename: att.name,
          mimeType: resolvedMime,
          size: att.size,
          data: Buffer.from(contentBytes, "base64"),
        });
      }
    }

    return results;
  }

  async markAsRead(messageId: string): Promise<void> {
    const res = await this.#authedFetch(
      `${GRAPH_API_BASE}/messages/${messageId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isRead: true }),
      },
    );
    if (!res.ok) {
      throw new Error(`MS Graph mark-as-read failed: ${res.status}`);
    }
  }
}
