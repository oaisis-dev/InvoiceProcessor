/**
 * IMAP adapter using the `imapflow` npm package.
 *
 * Translates IMAP mailbox operations into the EmailClient interface.
 * Unlike the Gmail/Outlook adapters this speaks raw IMAP so it works with
 * any standards-compliant mail server.
 */

import { ImapFlow, type MessageStructureObject } from "imapflow";
import { config } from "../core/config.js";
import type {
  EmailAttachment,
  EmailClient,
  EmailMessage,
  FetchEmailsOptions,
} from "../ports/email-client.js";

const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

interface ImapEmailOptions {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
}

export class ImapEmailClient implements EmailClient {
  #options: ImapEmailOptions;

  constructor(opts: ImapEmailOptions) {
    this.#options = opts;
  }

  #createClient(): ImapFlow {
    return new ImapFlow({
      host: this.#options.host,
      port: this.#options.port,
      secure: this.#options.secure,
      auth: {
        user: this.#options.user,
        pass: this.#options.password,
      },
      logger: false,
    });
  }

  async fetchEmails(options: FetchEmailsOptions): Promise<EmailMessage[]> {
    const client = this.#createClient();
    const results: EmailMessage[] = [];
    const maxResults = options.maxResults ?? config.maxEmailsPerPoll;

    try {
      await client.connect();
      const lock = await client.getMailboxLock("INBOX");

      try {
        // Build search criteria
        const searchCriteria: Record<string, unknown> = { seen: false };
        if (options.since) {
          searchCriteria.since = options.since;
        }

        const searchResult = await client.search(searchCriteria, { uid: true });
        // search() returns false when no matches, or number[]
        if (!searchResult || searchResult.length === 0) return [];

        // Take only the last N UIDs (most recent)
        const targetUids = searchResult.slice(-maxResults);

        const fetchOptions = {
          uid: true,
          envelope: true,
          flags: true,
        } as const;

        for await (const msg of client.fetch(targetUids, fetchOptions)) {
          results.push({
            id: String(msg.uid),
            subject: msg.envelope?.subject ?? "(no subject)",
            from: msg.envelope?.from?.[0]?.address ?? "",
            date: msg.envelope?.date ? new Date(msg.envelope.date) : new Date(),
            isRead: msg.flags?.has("\\Seen") ?? false,
          });
        }
      } finally {
        lock.release();
      }
    } finally {
      await client.logout();
    }

    return results;
  }

  async getAttachments(messageId: string): Promise<EmailAttachment[]> {
    const client = this.#createClient();
    const results: EmailAttachment[] = [];
    const maxAtt = config.maxAttachmentsPerEmail;
    const uid = Number(messageId);

    try {
      await client.connect();
      const lock = await client.getMailboxLock("INBOX");

      try {
        // Fetch the message structure first
        const fetchOptions = {
          uid: true,
          bodyStructure: true,
        } as const;

        for await (const msg of client.fetch([uid], fetchOptions)) {
          const structure = msg.bodyStructure;
          if (!structure) continue;

          // Collect attachment parts from the MIME structure
          const attachmentParts = this.#findAttachmentParts(structure as MessageStructureObject);

          for (const part of attachmentParts) {
            if (results.length >= maxAtt) break;

            const mimeType = `${part.type}/${part.subtype}`.toLowerCase();
            const filenameLower = (
              part.dispositionParameters?.filename ??
              part.parameters?.name ??
              ""
            ).toLowerCase();
            const isPdf =
              mimeType === "application/pdf" ||
              (mimeType === "application/octet-stream" &&
                filenameLower.endsWith(".pdf"));
            const isDocx =
              mimeType === DOCX_MIME_TYPE ||
              (mimeType === "application/octet-stream" &&
                filenameLower.endsWith(".docx"));

            if (!isPdf && !isDocx) continue;

            // Download the attachment part
            const { content } = await client.download(
              String(uid),
              part.part,
              { uid: true },
            );

            const chunks: Buffer[] = [];
            for await (const chunk of content) {
              chunks.push(
                Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk),
              );
            }
            const data = Buffer.concat(chunks);

            const filename =
              part.dispositionParameters?.filename ??
              part.parameters?.name ??
              (isDocx ? `attachment-${part.part}.docx` : `attachment-${part.part}.pdf`);

            results.push({
              filename,
              mimeType: isDocx ? DOCX_MIME_TYPE : "application/pdf",
              size: data.length,
              data,
            });
          }
        }
      } finally {
        lock.release();
      }
    } finally {
      await client.logout();
    }

    return results;
  }

  async markAsRead(messageId: string): Promise<void> {
    const client = this.#createClient();
    const uid = Number(messageId);

    try {
      await client.connect();
      const lock = await client.getMailboxLock("INBOX");

      try {
        await client.messageFlagsAdd([uid], ["\\Seen"], { uid: true });
      } finally {
        lock.release();
      }
    } finally {
      await client.logout();
    }
  }

  /**
   * Recursively find attachment parts in a MIME body structure.
   */
  #findAttachmentParts(
    structure: MessageStructureObject,
  ): Array<{
    part: string;
    type: string;
    subtype: string;
    parameters?: { [key: string]: string };
    dispositionParameters?: { [key: string]: string };
  }> {
    const parts: Array<{
      part: string;
      type: string;
      subtype: string;
      parameters?: { [key: string]: string };
      dispositionParameters?: { [key: string]: string };
    }> = [];

    if (
      structure.disposition === "attachment" ||
      (structure.disposition === "inline" && !structure.type.startsWith("text"))
    ) {
      parts.push({
        part: structure.part ?? "",
        type: structure.type,
        subtype: structure.type.split("/")[1] ?? "",
        parameters: structure.parameters,
        dispositionParameters: structure.dispositionParameters,
      });
    }

    if (structure.childNodes) {
      for (const child of structure.childNodes) {
        parts.push(...this.#findAttachmentParts(child));
      }
    }

    return parts;
  }
}
