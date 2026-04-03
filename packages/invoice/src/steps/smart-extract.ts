/**
 * SmartExtractStep -- calls the OCR service's /parse-and-extract endpoint.
 *
 * The OCR service handles parsing, multi-pass extraction, quality scoring,
 * and math validation internally. This step just orchestrates the call and
 * persists results to the database.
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
    const result = await this.ocrService.parseAndExtract({
      filePath: invoice.stored_path,
      strategy: "fast",
    });

    const { extraction, quality, parsing } = result;

    // Build invoice/vendor/customer info objects for metadata
    const invoiceInfo: Record<string, unknown> = {
      number: extraction.invoiceNumber,
      date: extraction.invoiceDate,
      due_date: extraction.dueDate,
      total: extraction.totalAmount,
      subtotal: extraction.subtotal,
      tax: extraction.taxAmount,
      tax_rate: extraction.taxRate,
      currency: extraction.currency,
      payment_terms: extraction.paymentTerms,
      purchase_order_number: extraction.purchaseOrderNumber,
    };

    const vendorInfo: Record<string, unknown> = {
      name: extraction.vendorName,
      address: extraction.vendorAddress,
      phone: extraction.vendorPhone,
      email: extraction.vendorEmail,
    };

    const customerInfo: Record<string, unknown> = {
      name: extraction.customerName,
      address: extraction.customerAddress,
    };

    // Build raw_extraction for deterministic re-normalization
    const summary: Record<string, unknown> = {};
    for (const key of ["total", "subtotal", "tax"] as const) {
      const val = invoiceInfo[key];
      if (val != null) summary[key] = val;
    }

    const rawLineItems = extraction.lineItems.map((li) => ({
      description: li.description,
      quantity: li.quantity,
      unit_price: li.unitPrice,
      total: li.total,
      unit_of_measure: li.unitOfMeasure,
      category: li.category,
      item_code: li.itemCode,
    }));

    const rawExtraction: Record<string, unknown> = {
      header: {
        ...invoiceInfo,
        ...(extraction.vendorName ? { vendor_name: extraction.vendorName } : {}),
      },
      line_items: rawLineItems,
      summary,
    };

    await this.invoiceRepo.storeRawExtraction(invoice.id, rawExtraction);
    invoice.raw_extraction = rawExtraction;

    const metadata: Record<string, unknown> = {
      "Invoice Information": invoiceInfo,
      "Vendor Information": vendorInfo,
      "Customer Information": customerInfo,
      extraction_method: "smart_extract",
      ocr_quality_score: quality.score,
      ocr_quality_issues: quality.issues,
      ocr_passes_used: quality.passesUsed,
      ocr_strategy: parsing.strategyUsed,
      page_count: parsing.pageCount,
      tables_found: parsing.tablesFound,
      ocr_processing_time_ms: result.processingTimeMs,
    };

    await this.invoiceRepo.storeExtractionResults(
      invoice.id,
      metadata,
      extraction.vendorName,
      extraction.invoiceNumber,
      extraction.invoiceDate,
      extraction.totalAmount,
    );

    // Persist line items
    if (extraction.lineItems.length > 0) {
      const items: Record<string, unknown>[] = [];
      for (const li of extraction.lineItems) {
        if (!li.description?.trim()) continue;
        items.push({
          description: li.description,
          quantity: li.quantity,
          unit_price: li.unitPrice,
          extended_price: li.total,
          unit: li.unitOfMeasure,
          item_code: li.itemCode,
          category: li.category,
          sort_order: items.length + 1,
        });
      }
      if (items.length > 0) {
        await this.lineItemRepo.bulkUpsert(invoice.id, items);
      }
    }

    // Update in-memory record
    invoice.metadata = metadata;
    invoice.vendor_name = extraction.vendorName;
    invoice.invoice_number = extraction.invoiceNumber;
    invoice.total_amount = extraction.totalAmount;

    return invoice;
  }
}
