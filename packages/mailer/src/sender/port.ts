/**
 * Email sending port -- defines the interface and data types for email delivery.
 *
 * Any feature that needs to send emails imports from here.
 * Concrete adapters (Brevo, console, etc.) implement EmailSenderPort.
 */

/** A single outbound email. */
export interface EmailMessage {
  readonly toEmail: string;
  readonly toName: string | null;
  readonly subject: string;
  readonly htmlContent: string;
  readonly replyTo?: string | null;
}

/** Result returned by an email sender after attempting delivery. */
export interface EmailSendResult {
  readonly providerMessageId: string | null;
  readonly provider: string;
}

/** Interface for email sending adapters. */
export interface EmailSenderPort {
  /** Provider identifier (e.g. "brevo", "console"). */
  readonly provider: string;
  send(message: EmailMessage): Promise<EmailSendResult>;
}
