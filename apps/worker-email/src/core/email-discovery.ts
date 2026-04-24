/**
 * Keyword matching to identify emails likely containing invoices.
 * Filters out noise before we spend resources on full ingestion.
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
  const lower = (subject ?? "").toLowerCase();
  return INVOICE_KEYWORDS.some((kw) => lower.includes(kw));
}

/**
 * Returns all matching keywords found in the subject (useful for logging).
 */
export function matchedKeywords(subject: string): string[] {
  const lower = (subject ?? "").toLowerCase();
  return INVOICE_KEYWORDS.filter((kw) => lower.includes(kw)) as string[];
}

/**
 * Decide whether an email should be ingested based on its subject OR any
 * attachment filename matching an invoice keyword.
 *
 * Rationale: vendor emails often have terse subjects ("Your statement",
 * "Auto-generated", "March 2026") that don't trivially match, but the
 * attachment is typically named like `invoice_sysco_2026-03.pdf`. And
 * operators forwarding ad-hoc invoices sometimes write loose subjects
 * ("waste removal bill") whose keyword sits outside the default filter
 * but is still a strong signal.
 *
 * Returns `{ match: true, matched: [...] }` if any keyword hits in either
 * the subject or any attachment filename.
 */
export function shouldIngest(
  subject: string,
  attachmentFilenames: readonly string[],
): { match: boolean; matched: string[] } {
  const subjectMatches = matchedKeywords(subject);
  const filenameMatches: string[] = [];
  for (const name of attachmentFilenames) {
    const lower = (name ?? "").toLowerCase();
    for (const kw of INVOICE_KEYWORDS) {
      if (lower.includes(kw) && !filenameMatches.includes(kw)) {
        filenameMatches.push(kw);
      }
    }
  }
  const matched = Array.from(new Set([...subjectMatches, ...filenameMatches]));
  return { match: matched.length > 0, matched };
}
