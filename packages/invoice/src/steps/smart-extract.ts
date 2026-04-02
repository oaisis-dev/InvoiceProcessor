/**
 * SmartExtractStep -- multi-pass quality-driven extraction.
 *
 * Stub that calls OcrServicePort.extractInvoice().
 * The full multi-pass logic (quality scoring, fallback models, merging)
 * lives in the OCR service; this step orchestrates the call and persists
 * results.
 */

import type {
  InvoiceRecord,
  InvoiceRepository,
  LineItemRepository,
} from "@invoiceprocessor/shared";

import type { PipelineStep } from "../pipeline/step.js";
import type { OcrServicePort } from "../ports/ocr-service.js";

export class SmartExtractStep implements PipelineStep {
  readonly stageName = "smart_extraction";
  readonly progressWeight = 53;

  constructor(
    private readonly ocrService: OcrServicePort,
    private readonly invoiceRepo: InvoiceRepository,
    private readonly lineItemRepo: LineItemRepository,
  ) {}

  async shouldRun(invoice: InvoiceRecord): Promise<boolean> {
    return !("Invoice Information" in invoice.metadata);
  }

  async execute(invoice: InvoiceRecord): Promise<InvoiceRecord> {
    const meta = invoice.metadata as Record<string, unknown>;
    const pageCount =
      typeof meta.page_count === "number" ? meta.page_count : 1;

    // Call the OCR service for extraction
    const result = await this.ocrService.extractInvoice(
      invoice.stored_path,
      pageCount,
    );

    const { invoiceInfo, vendorInfo, customerInfo, lineItems } = result;

    // Build raw_extraction for deterministic re-normalization
    const summary: Record<string, unknown> = {};
    for (const key of ["total", "subtotal", "tax", "freight", "shipping", "discount"]) {
      const val = invoiceInfo[key];
      if (val != null) summary[key] = val;
    }
    const rawExtraction: Record<string, unknown> = {
      header: {
        ...invoiceInfo,
        ...(vendorInfo.name ? { vendor_name: vendorInfo.name } : {}),
      },
      line_items: lineItems ?? [],
      summary,
    };
    await this.invoiceRepo.storeRawExtraction(invoice.id, rawExtraction);
    invoice.raw_extraction = rawExtraction;

    const vendorName = (vendorInfo.name as string) ?? null;
    const invoiceNumber = (invoiceInfo.number as string) ?? null;
    const invoiceDate = (invoiceInfo.date as string) ?? null;
    const totalStr = invoiceInfo.total;
    const totalAmount = totalStr != null ? Number(totalStr) || null : null;

    const metadata: Record<string, unknown> = {
      "Invoice Information": invoiceInfo,
      "Vendor Information": vendorInfo,
      "Customer Information": customerInfo,
      document_type: result.documentType,
      is_invoice_confidence: result.isInvoiceConfidence,
      extraction_method: "smart_extract",
    };

    await this.invoiceRepo.storeExtractionResults(
      invoice.id,
      metadata,
      vendorName,
      invoiceNumber,
      invoiceDate,
      totalAmount,
    );

    if (lineItems && lineItems.length > 0) {
      const items: Record<string, unknown>[] = [];
      for (const rawItem of lineItems) {
        const desc = rawItem.description;
        if (!desc || !String(desc).trim()) continue;
        items.push({
          ...rawItem,
          sort_order: items.length + 1,
        });
      }
      if (items.length > 0) {
        await this.lineItemRepo.bulkUpsert(invoice.id, items);
      }
    }

    // Update in-memory record
    invoice.metadata = metadata;
    invoice.vendor_name = vendorName;
    invoice.invoice_number = invoiceNumber;
    invoice.total_amount = totalAmount;

    return invoice;
  }
}
