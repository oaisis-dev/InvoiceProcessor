/**
 * Port interface for email provider adapters.
 * Each provider (Gmail, Outlook, IMAP) implements this contract.
 */

export interface EmailMessage {
  /** Provider-specific message ID */
  id: string;
  /** Email subject line */
  subject: string;
  /** Sender email address */
  from: string;
  /** Date the email was received */
  date: Date;
  /** Whether the message has been read */
  isRead: boolean;
}

export interface EmailAttachment {
  /** Filename of the attachment */
  filename: string;
  /** MIME type (e.g. "application/pdf") */
  mimeType: string;
  /** Size in bytes */
  size: number;
  /** Raw attachment data */
  data: Buffer;
}

export interface FetchEmailsOptions {
  /** Only fetch emails received after this date */
  since?: Date;
  /** Maximum number of emails to return */
  maxResults?: number;
}

export interface EmailClient {
  /**
   * Fetch unread emails that may contain invoice attachments.
   */
  fetchEmails(options: FetchEmailsOptions): Promise<EmailMessage[]>;

  /**
   * Get PDF attachments from a specific email message.
   */
  getAttachments(messageId: string): Promise<EmailAttachment[]>;

  /**
   * Mark a message as read / processed so it is not fetched again.
   */
  markAsRead(messageId: string): Promise<void>;
}
