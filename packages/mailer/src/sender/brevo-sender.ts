/**
 * Brevo (formerly Sendinblue) email sender adapter.
 *
 * Uses the Brevo transactional email REST API via fetch (no SDK).
 */

import type { EmailMessage, EmailSendResult, EmailSenderPort } from "./port.js";

const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";

/** Sends transactional emails via the Brevo REST API. */
export class BrevoEmailSender implements EmailSenderPort {
  readonly provider = "brevo" as const;
  private readonly apiKey: string;
  private readonly senderEmail: string;
  private readonly senderName: string;

  constructor(
    apiKey: string,
    senderEmail: string,
    senderName = "Invoice Intelligence",
  ) {
    this.apiKey = apiKey;
    this.senderEmail = senderEmail;
    this.senderName = senderName;
  }

  async send(message: EmailMessage): Promise<EmailSendResult> {
    const body: Record<string, unknown> = {
      sender: { email: this.senderEmail, name: this.senderName },
      to: [
        {
          email: message.toEmail,
          name: message.toName ?? message.toEmail,
        },
      ],
      subject: message.subject,
      htmlContent: message.htmlContent,
    };
    if (message.replyTo) {
      body.replyTo = { email: message.replyTo };
    }

    const response = await fetch(BREVO_API_URL, {
      method: "POST",
      headers: {
        "api-key": this.apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(
        `Brevo API error sending to ${message.toEmail}: ${response.status} ${text}`,
      );
    }

    const result = (await response.json()) as { messageId?: string };
    return {
      providerMessageId: result.messageId ?? null,
      provider: "brevo",
    };
  }
}
