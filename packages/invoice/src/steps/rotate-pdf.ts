/**
 * RotatePdfStep -- PDF rotation detection and correction.
 *
 * Stub that calls OcrServicePort.rotatePdf().
 */

import type {
  InvoiceRecord,
  InvoiceRepository,
} from "@invoiceprocessor/shared";

import type { PipelineStep } from "../pipeline/step.js";
import type { OcrServicePort } from "../ports/ocr-service.js";

export class RotatePdfStep implements PipelineStep {
  readonly stageName = "rotate_pdf";
  readonly progressWeight = 5;

  constructor(
    private readonly ocrService: OcrServicePort,
    private readonly invoiceRepo: InvoiceRepository,
  ) {}

  async shouldRun(invoice: InvoiceRecord): Promise<boolean> {
    return !(invoice.metadata as Record<string, unknown>).rotation_checked;
  }

  async execute(invoice: InvoiceRecord): Promise<InvoiceRecord> {
    const result = await this.ocrService.rotatePdf(invoice.stored_path);

    const metadataUpdates: Record<string, unknown> = {
      rotation_checked: true,
      was_rotated: result.wasRotated,
    };

    await this.invoiceRepo.updateMetadata(invoice.id, metadataUpdates);
    Object.assign(invoice.metadata, metadataUpdates);

    return invoice;
  }
}
