/**
 * VerifyDocumentStep -- determines whether the document is an invoice.
 *
 * Translated from backend/worker-invoice-processor/src/pipeline/steps/verify_document.py
 *
 * Detection uses two layers:
 * 1. LLM document_type classification (set during extraction)
 * 2. Heuristic fallback: all key invoice fields missing
 */

import type {
  InvoiceRecord,
  InvoiceRepository,
} from "@invoiceprocessor/shared";

import { NON_INVOICE_TYPES } from "../domain/enums.js";
import type { PipelineStep } from "../pipeline/step.js";

/** Below this confidence, an "invoice" classification is treated as suspect. */
const LOW_CONFIDENCE_THRESHOLD = 0.3;

export class VerifyDocumentStep implements PipelineStep {
  readonly stageName = "verification";
  readonly progressWeight = 5;

  constructor(private readonly invoiceRepo: InvoiceRepository) {}

  async shouldRun(invoice: InvoiceRecord): Promise<boolean> {
    return !(invoice.metadata as Record<string, unknown>).document_verified;
  }

  async execute(invoice: InvoiceRecord): Promise<InvoiceRecord> {
    const isNonInvoice = checkNonInvoice(invoice);

    // Persist flag to DB
    await this.invoiceRepo.updateNonInvoiceFlag(invoice.id, isNonInvoice);
    invoice.is_non_invoice = isNonInvoice;

    const metadataUpdates: Record<string, unknown> = {
      document_verified: true,
    };

    if (isNonInvoice) {
      const meta = invoice.metadata as Record<string, unknown>;
      const docType = String(meta.document_type ?? "unknown").toLowerCase();
      const confidence = Number(meta.is_invoice_confidence ?? 0);
      const typeLabel =
        docType === "other" || docType === "unknown"
          ? "a non-invoice document"
          : `a ${docType.replace(/_/g, " ")}`;

      const recommendation: Record<string, unknown> = {
        type: "non_invoice_detected",
        message:
          `This document appears to be ${typeLabel}, ` +
          "not an invoice. " +
          "You can override this and manually enter the data.",
        document_type: docType,
        is_invoice_confidence: confidence,
      };

      metadataUpdates.is_non_invoice = true;
      metadataUpdates.non_invoice_recommendation = recommendation;
    } else {
      metadataUpdates.is_non_invoice = false;
    }

    await this.invoiceRepo.updateMetadata(invoice.id, metadataUpdates);
    Object.assign(invoice.metadata, metadataUpdates);

    return invoice;
  }
}

/**
 * Determine whether the document is a non-invoice.
 *
 * Signal 1: LLM classified document_type as a non-invoice type.
 * Signal 2: LLM says "invoice" but with very low confidence.
 * Signal 3: ALL key invoice fields are missing (heuristic fallback).
 */
function checkNonInvoice(invoice: InvoiceRecord): boolean {
  const meta = invoice.metadata as Record<string, unknown>;
  const docType = String(meta.document_type ?? "invoice").toLowerCase();
  const confidence = Number(meta.is_invoice_confidence ?? 1.0);

  // Signal 1: LLM explicitly classified as non-invoice
  if (NON_INVOICE_TYPES.has(docType)) return true;

  // Signal 2: "invoice" but very low confidence
  if (confidence < LOW_CONFIDENCE_THRESHOLD) return true;

  // Signal 3: Heuristic -- ALL key fields missing
  const invoiceInfo =
    (meta["Invoice Information"] as Record<string, unknown>) ?? {};
  const vendorInfo =
    (meta["Vendor Information"] as Record<string, unknown>) ?? {};
  const hasNumber = Boolean(invoiceInfo.number);
  const hasTotal = Boolean(invoiceInfo.total);
  const hasVendor = Boolean(vendorInfo.name);
  const hasDate = Boolean(invoiceInfo.date);

  if (!hasNumber && !hasTotal && !hasVendor && !hasDate) return true;

  return false;
}
