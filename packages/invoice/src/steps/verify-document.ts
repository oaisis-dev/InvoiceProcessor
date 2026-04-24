/**
 * VerifyDocumentStep — flags non-invoice PDFs for manual review.
 *
 * Phase 0b rewrite:
 *  - Reads `metadata.ocr.document_type` + `metadata.ocr.is_invoice_confidence`
 *    (populated by SmartExtract from the Phase 0a OCR classifier).
 *  - Legacy heuristic fallback over `metadata["Invoice Information"]` is gone
 *    — Phase 0b deletes that blob from metadata.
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

    // Persist flag to DB.
    await this.invoiceRepo.updateNonInvoiceFlag(invoice.id, isNonInvoice);
    invoice.is_non_invoice = isNonInvoice;

    const metadataUpdates: Record<string, unknown> = {
      document_verified: true,
      is_non_invoice: isNonInvoice,
    };

    if (isNonInvoice) {
      const { documentType, confidence } = readOcrClassifier(invoice);
      const typeLabel =
        documentType === "other" || documentType === "unknown"
          ? "a non-invoice document"
          : `a ${documentType.replace(/_/g, " ")}`;

      metadataUpdates.non_invoice_recommendation = {
        type: "non_invoice_detected",
        message:
          `This document appears to be ${typeLabel}, ` +
          "not an invoice. " +
          "You can override this and manually enter the data.",
        document_type: documentType,
        is_invoice_confidence: confidence,
      };
    }

    await this.invoiceRepo.updateMetadata(invoice.id, metadataUpdates);
    Object.assign(invoice.metadata as Record<string, unknown>, metadataUpdates);

    return invoice;
  }
}

interface OcrClassifierSignal {
  documentType: string;
  confidence: number;
}

/**
 * Read `metadata.ocr.document_type` + `metadata.ocr.is_invoice_confidence`.
 * Returns sensible defaults if the OCR telemetry subtree is missing (pre-
 * Phase-0b invoices or OCR never ran).
 */
function readOcrClassifier(invoice: InvoiceRecord): OcrClassifierSignal {
  const meta = invoice.metadata as Record<string, unknown>;
  const ocr = (meta.ocr as Record<string, unknown> | undefined) ?? {};
  return {
    documentType: String(ocr.document_type ?? "unknown").toLowerCase(),
    confidence: Number(ocr.is_invoice_confidence ?? 1.0),
  };
}

/**
 * Determine whether the document is a non-invoice.
 *
 * Signal 1: LLM classified document_type as a non-invoice type.
 * Signal 2: LLM says "invoice" but with very low confidence.
 * (Phase 0b removed the old "all key fields missing" metadata heuristic —
 *  it read metadata["Invoice Information"] which no longer exists.)
 */
function checkNonInvoice(invoice: InvoiceRecord): boolean {
  const { documentType, confidence } = readOcrClassifier(invoice);

  // Signal 1: LLM explicitly classified as non-invoice.
  if (NON_INVOICE_TYPES.has(documentType)) return true;

  // Signal 2: "invoice" but very low confidence.
  if (confidence < LOW_CONFIDENCE_THRESHOLD) return true;

  return false;
}
