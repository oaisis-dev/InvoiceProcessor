/**
 * Gmail REST API adapter using native `fetch`.
 *
 * Handles OAuth token management with auto-refresh and rate-limit awareness.
 * Translates the Gmail API v1 REST endpoints into the EmailClient interface.
 */

import { config } from "../core/config.js";
import type {
  EmailAttachment,
  EmailClient,
  EmailMessage,
  FetchEmailsOptions,
} from "../ports/email-client.js";

const GMAIL_API_BASE = "https://www.googleapis.com/gmail/v1/users/me";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const TOKEN_EXPIRY_BUFFER_MS = 5 * 60 * 1000;
const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

interface GmailApiOptions {
  accessToken: string;
  refreshToken: string;
  expiryDate?: string;
}

interface GmailMessageListResponse {
  messages?: { id: string; threadId: string }[];
  nextPageToken?: string;
}

interface GmailHeader {
  name: string;
  value: string;
}

interface GmailMessagePart {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: { attachmentId?: string; size?: number; data?: string };
  parts?: GmailMessagePart[];
}

interface GmailMessageResponse {
  id: string;
  payload?: GmailMessagePart;
  internalDate?: string;
  labelIds?: string[];
}

interface GmailAttachmentResponse {
  size: number;
  data: string; // URL-safe base64
}

interface TokenRefreshResponse {
  access_token: string;
  expires_in: number;
  token_type: string;
}

export class GmailApiClient implements EmailClient {
  #accessToken: string;
  #refreshToken: string;
  #expiryDate: number | null;
  #refreshPromise: Promise<void> | null = null;

  constructor(opts: GmailApiOptions) {
    this.#accessToken = opts.accessToken;
    this.#refreshToken = opts.refreshToken;
    this.#expiryDate = opts.expiryDate ? new Date(opts.expiryDate).getTime() : null;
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
      client_id: config.gmail.clientId,
      client_secret: config.gmail.clientSecret,
      refresh_token: this.#refreshToken,
      grant_type: "refresh_token",
    });

    const res = await fetch(TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Gmail token refresh failed: ${res.status} ${text}`);
    }

    const data = (await res.json()) as TokenRefreshResponse;
    this.#accessToken = data.access_token;
    this.#expiryDate = Date.now() + data.expires_in * 1000;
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
    // Handle rate limiting with simple back-off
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

    // Dropped `-from:me` (was silently filtering self-forwarded test + legit
    // intra-org forwards). Broadened `filename:pdf` → accept .docx too;
    // docx files convert to PDF in the OCR service preprocessing step.
    // Subject / attachment-filename keyword matching happens in the worker
    // after the fetch (see shouldIngest in core/email-discovery.ts).
    const parts: string[] = ["is:unread", "has:attachment", "(filename:pdf OR filename:docx)"];
    const q = parts.join(" ");

    const messageIds: string[] = [];
    let pageToken: string | undefined;
    const maxPages = 3;
    let page = 0;

    while (page < maxPages && messageIds.length < maxResults) {
      const params = new URLSearchParams({
        q,
        maxResults: String(Math.min(maxResults, 50)),
      });
      if (pageToken) params.set("pageToken", pageToken);

      const res = await this.#authedFetch(
        `${GMAIL_API_BASE}/messages?${params}`,
      );
      if (!res.ok) {
        throw new Error(`Gmail list messages failed: ${res.status}`);
      }

      const body = (await res.json()) as GmailMessageListResponse;
      for (const m of body.messages ?? []) {
        messageIds.push(m.id);
      }
      pageToken = body.nextPageToken;
      page++;
      if (!pageToken) break;
    }

    const ids = messageIds.slice(0, maxResults);
    const messages = await Promise.all(ids.map((id) => this.#getMessage(id)));
    return messages.filter((m): m is EmailMessage => m !== null);
  }

  async #getMessage(id: string): Promise<EmailMessage | null> {
    const res = await this.#authedFetch(
      `${GMAIL_API_BASE}/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`,
    );
    if (!res.ok) return null;

    const msg = (await res.json()) as GmailMessageResponse;
    const headers = msg.payload?.headers ?? [];
    const subject =
      headers.find((h) => h.name === "Subject")?.value ?? "(no subject)";
    const from = headers.find((h) => h.name === "From")?.value ?? "";
    const date = msg.internalDate
      ? new Date(Number(msg.internalDate))
      : new Date();
    const isRead = !(msg.labelIds ?? []).includes("UNREAD");

    return { id: msg.id, subject, from, date, isRead };
  }

  async getAttachments(messageId: string): Promise<EmailAttachment[]> {
    const res = await this.#authedFetch(
      `${GMAIL_API_BASE}/messages/${messageId}?format=full`,
    );
    if (!res.ok) {
      throw new Error(`Gmail get message failed: ${res.status}`);
    }
    const msg = (await res.json()) as GmailMessageResponse;
    const parts = msg.payload?.parts ?? [];
    return this.#extractAttachments(messageId, parts);
  }

  async #extractAttachments(
    messageId: string,
    parts: GmailMessagePart[],
  ): Promise<EmailAttachment[]> {
    const results: EmailAttachment[] = [];
    const maxAtt = config.maxAttachmentsPerEmail;

    for (const part of parts) {
      if (results.length >= maxAtt) break;

      const mimeType = part.mimeType ?? "application/octet-stream";
      const filenameLower = (part.filename ?? "").toLowerCase();
      const isPdf =
        mimeType === "application/pdf" || filenameLower.endsWith(".pdf");
      const isDocx =
        mimeType === DOCX_MIME_TYPE || filenameLower.endsWith(".docx");
      // octet-stream is Gmail's fallback for unknown/miscategorized MIMEs —
      // accept it and let the extension decide downstream handling.
      const isOctetStream = mimeType === "application/octet-stream";
      if (
        part.filename &&
        part.body?.attachmentId &&
        (isPdf || isDocx || isOctetStream)
      ) {
        const attRes = await this.#authedFetch(
          `${GMAIL_API_BASE}/messages/${messageId}/attachments/${part.body.attachmentId}`,
        );
        if (attRes.ok) {
          const attBody = (await attRes.json()) as GmailAttachmentResponse;
          // Gmail returns URL-safe base64: replace - with + and _ with /
          const standardBase64 = attBody.data
            .replace(/-/g, "+")
            .replace(/_/g, "/");
          // Normalize octet-stream → the mime suggested by the extension
          // so downstream (classifier / storage / OCR) sees a real type.
          const resolvedMime = isOctetStream
            ? filenameLower.endsWith(".docx")
              ? DOCX_MIME_TYPE
              : "application/pdf"
            : mimeType;
          results.push({
            filename: part.filename,
            mimeType: resolvedMime,
            size: attBody.size,
            data: Buffer.from(standardBase64, "base64"),
          });
        }
      }

      // Recurse into nested parts
      if (part.parts) {
        const nested = await this.#extractAttachments(messageId, part.parts);
        for (const att of nested) {
          if (results.length >= maxAtt) break;
          results.push(att);
        }
      }
    }
    return results;
  }

  async markAsRead(messageId: string): Promise<void> {
    const res = await this.#authedFetch(
      `${GMAIL_API_BASE}/messages/${messageId}/modify`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ removeLabelIds: ["UNREAD"] }),
      },
    );
    if (!res.ok) {
      throw new Error(`Gmail mark-as-read failed: ${res.status}`);
    }
  }
}
