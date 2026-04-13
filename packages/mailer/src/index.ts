/**
 * @invoiceprocessor/mailer — email templating, rendering, and sending.
 *
 * Provides Pug-based email templates with shared layouts and pluggable
 * sender adapters (Brevo, console, etc.).
 */

// Sender port + adapters
export type { EmailMessage, EmailSendResult, EmailSenderPort } from "./sender/port.js";
export { BrevoEmailSender } from "./sender/brevo-sender.js";
export { ConsoleEmailSender } from "./sender/console-sender.js";

// Renderer
export { render } from "./renderer.js";

// High-level API
export { Mailer } from "./mailer.js";
export type { MailerOptions } from "./mailer.js";

// Utils
export { escapeHtml } from "./escape.js";
