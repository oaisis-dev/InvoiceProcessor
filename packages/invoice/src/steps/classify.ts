/**
 * ClassifyStep — hollow in v1.
 *
 * Category / auto-coding is explicitly deferred (plan's Deferred Features #5).
 * The step stays wired in the pipeline as a seat-saver — when classification
 * returns post-v1 there's no build-pipeline edit needed. `shouldRun` always
 * returns false, so `execute` never runs; the constructor signature is frozen
 * for binary-compat with build-pipeline.ts.
 */

import type {
  InvoiceRecord,
  LineItemRepository,
} from "@invoiceprocessor/shared";

import type { PipelineStep } from "../pipeline/step.js";
import type { OcrServicePort } from "../ports/ocr-service.js";

export class ClassifyStep implements PipelineStep {
  readonly stageName = "classification";
  readonly progressWeight = 0;

  constructor(
    _ocrService: OcrServicePort,
    _lineItemRepo: LineItemRepository,
  ) {}

  async shouldRun(_invoice: InvoiceRecord): Promise<boolean> {
    return false;
  }

  async execute(invoice: InvoiceRecord): Promise<InvoiceRecord> {
    return invoice;
  }
}
