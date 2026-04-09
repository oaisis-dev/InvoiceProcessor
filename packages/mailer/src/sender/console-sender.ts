/** Console email sender -- logs emails to stdout for dev/test environments. */

import type { EmailMessage, EmailSendResult, EmailSenderPort } from "./port.js";

/** Logs email content instead of sending. Useful for local dev and tests. */
export class ConsoleEmailSender implements EmailSenderPort {
  readonly provider = "console" as const;
  async send(message: EmailMessage): Promise<EmailSendResult> {
    console.log(
      `Console email -> ${message.toEmail} | Subject: ${message.subject} | Body length: ${message.htmlContent.length}`,
    );
    return { providerMessageId: null, provider: "console" };
  }
}
