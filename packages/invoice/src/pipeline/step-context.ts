/**
 * StepContext — in-memory hand-off between pipeline steps for ONE invoice run.
 *
 * Motivation: SmartExtract receives `canonical_extraction` + per-line canonicals
 * from OCR and needs to hand them to NormalizeStep. Without this context, the
 * two steps would have to round-trip via the DB (read back `raw_extraction`
 * after SmartExtract wrote it). This saves the round-trip and — more
 * importantly — lets us keep `raw_extraction` as audit-only while passing the
 * canonical view directly in-process.
 *
 * Lives in memory for the duration of ONE pipeline invocation. Not persisted.
 * SmartExtract writes; NormalizeStep reads. Root + sibling invoices each get
 * their own entry keyed by their invoice_id.
 *
 * Phase 0b.
 */

import type {
  CanonicalExtraction,
  LineItemCanonical,
} from "../ports/ocr-service.js";

export interface PerInvoiceStepContext {
  /** Header + summary canonical values emitted by OCR. */
  canonicalExtraction: CanonicalExtraction;
  /** Per-line canonical values (aligned with invoice_line_items DB columns). */
  lineItems: LineItemCanonical[];
}

export class StepContext {
  private readonly store = new Map<string, PerInvoiceStepContext>();

  set(invoiceId: string, ctx: PerInvoiceStepContext): void {
    this.store.set(invoiceId, ctx);
  }

  get(invoiceId: string): PerInvoiceStepContext | undefined {
    return this.store.get(invoiceId);
  }

  has(invoiceId: string): boolean {
    return this.store.has(invoiceId);
  }

  clear(): void {
    this.store.clear();
  }
}
