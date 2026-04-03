/**
 * RotatePdfStep -- no-op pass-through.
 *
 * PDF rotation is not needed because the OCR service's parsers
 * (Unstructured / LlamaParse) handle page orientation automatically.
 * This step is kept in the pipeline for progress tracking.
 */

import type {
  InvoiceRecord,
  InvoiceRepository,
} from "@invoiceprocessor/shared";

import type { PipelineStep } from "../pipeline/step.js";

export class RotatePdfStep implements PipelineStep {
  readonly stageName = "rotate_pdf";
  readonly progressWeight = 5;

  constructor(
    private readonly invoiceRepo: InvoiceRepository,
  ) {}

  async shouldRun(invoice: InvoiceRecord): Promise<boolean> {
    return !(invoice.metadata as Record<string, unknown>).rotation_checked;
  }

  async execute(invoice: InvoiceRecord): Promise<InvoiceRecord> {
    const metadataUpdates: Record<string, unknown> = {
      rotation_checked: true,
      was_rotated: false,
    };

    await this.invoiceRepo.updateMetadata(invoice.id, metadataUpdates);
    Object.assign(invoice.metadata, metadataUpdates);

    return invoice;
  }
}
