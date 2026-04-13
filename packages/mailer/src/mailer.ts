/**
 * High-level Mailer — combines template rendering with email sending.
 *
 * Usage:
 *   const mailer = new Mailer({ sender: new BrevoEmailSender(...) });
 *   await mailer.renderAndSend("notification", { title, body }, recipient, subject);
 */

import { render } from "./renderer.js";
import type { EmailMessage, EmailSendResult, EmailSenderPort } from "./sender/port.js";

export interface MailerOptions {
  /** The email sender adapter (Brevo, console, etc.). */
  sender: EmailSenderPort;
  /** Base URL of the app, used for CTA links in templates. */
  appUrl?: string;
}

export class Mailer {
  private readonly sender: EmailSenderPort;
  private readonly appUrl: string;

  constructor(opts: MailerOptions) {
    this.sender = opts.sender;
    this.appUrl = opts.appUrl ?? "";
  }

  /** Render a Pug template to an HTML string (no sending). */
  render(templateName: string, data: Record<string, unknown> = {}): string {
    return render(templateName, { appUrl: this.appUrl, ...data });
  }

  /** Render a template and send the resulting email. */
  async renderAndSend(
    templateName: string,
    data: Record<string, unknown>,
    recipient: { email: string; name?: string | null },
    subject: string,
    options?: { replyTo?: string },
  ): Promise<EmailSendResult> {
    const htmlContent = this.render(templateName, data);
    return this.sender.send({
      toEmail: recipient.email,
      toName: recipient.name ?? null,
      subject,
      htmlContent,
      replyTo: options?.replyTo,
    });
  }

  /** Send a pre-rendered email message (passthrough to sender). */
  async send(message: EmailMessage): Promise<EmailSendResult> {
    return this.sender.send(message);
  }
}
