/**
 * Subject-line keyword matching to identify emails likely containing invoices.
 * Filters out noise before we spend resources downloading attachments.
 */

const INVOICE_KEYWORDS = [
  "invoice",
  "facture",
  "rechnung",
  "faktura",
  "receipt",
  "bill",
  "statement",
  "payment",
  "credit note",
  "debit note",
  "remittance",
  "purchase order",
  "po #",
  "billing",
] as const;

/**
 * Quick pre-filter: returns `true` when the email subject contains at least
 * one keyword that suggests an invoice or financial document.
 *
 * The check is case-insensitive and works across common languages.
 */
export function isLikelyInvoiceEmail(subject: string): boolean {
  const lower = subject.toLowerCase();
  return INVOICE_KEYWORDS.some((kw) => lower.includes(kw));
}

/**
 * Returns all matching keywords found in the subject (useful for logging).
 */
export function matchedKeywords(subject: string): string[] {
  const lower = subject.toLowerCase();
  return INVOICE_KEYWORDS.filter((kw) => lower.includes(kw)) as string[];
}
