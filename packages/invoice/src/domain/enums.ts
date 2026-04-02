/**
 * Domain enums for the invoice processing pipeline.
 *
 * Re-exports from @invoiceprocessor/shared for convenience; adds
 * pipeline-specific constants.
 */

export {
  InvoiceStatus,
  ProcessingStage,
  JobStatus,
  Source,
  EmailIngestionStatus,
  EmailAttachmentStatus,
} from "@invoiceprocessor/shared";

/** Document types that are definitively not invoices. */
export const NON_INVOICE_TYPES: ReadonlySet<string> = new Set([
  "receipt",
  "packing_slip",
  "purchase_order",
  "menu",
  "statement",
  "credit_memo",
  "other",
]);

/** Layout region of a document element. */
export const LayoutRegion = {
  header: "header",
  table: "table",
  footer: "footer",
  other: "other",
} as const;
export type LayoutRegion = (typeof LayoutRegion)[keyof typeof LayoutRegion];
