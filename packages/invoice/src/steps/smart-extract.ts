/**
 * SmartExtractStep -- calls the OCR service's /parse-and-extract endpoint.
 *
 * The OCR service parses the PDF, segments it into distinct invoices, and
 * runs multi-pass extraction + quality scoring per segment. This step:
 *   1. Persists invoices[0] to the existing invoice row (the root).
 *   2. Inserts sibling invoice rows for invoices[1..n-1], linked to the root
 *      via parent_invoice_id.
 *
 * Line items for each segment are persisted against their respective row.
 */

import type {
  InvoiceRecord,
  InvoiceRepository,
  LineItemRepository,
} from "@invoiceprocessor/shared";

import type { PipelineStep } from "../pipeline/step.js";
import type {
  OcrInvoiceExtraction,
  OcrPageRange,
  OcrQualityScore,
  OcrServicePort,
  PerInvoiceResult,
} from "../ports/ocr-service.js";

interface ParsingMeta {
  strategyUsed: string;
  pageCount: number;
  tablesFound: number;
}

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

    const parsingMeta: ParsingMeta = {
      strategyUsed: result.parsing.strategyUsed,
      pageCount: result.parsing.pageCount,
      tablesFound: result.parsing.tablesFound,
    };

    // Guard against empty invoices[] — synthesize a single entry from the
    // legacy top-level extraction/quality fields (matches OcrServiceClient's
    // fallback behavior for OCR services on the old response shape).
    const segments: PerInvoiceResult[] =
      result.invoices.length > 0
        ? result.invoices
        : [
            {
              extraction: result.extraction,
              quality: result.quality,
              pages: { start: 1, end: Math.max(result.parsing.pageCount, 1) },
            },
          ];

    // 1. Persist the first (root) segment to the existing invoice row.
    await this.persistSegmentToRoot(invoice, segments[0]!, parsingMeta, result.processingTimeMs);

    // 2. Fan out: create sibling invoice rows for remaining segments.
    for (let i = 1; i < segments.length; i++) {
      await this.createSibling(invoice, segments[i]!, parsingMeta, result.processingTimeMs);
    }

    return invoice;
  }

  /** Persist a segment's extraction/quality/line-items onto the given root invoice row. */
  private async persistSegmentToRoot(
    invoice: InvoiceRecord,
    segment: PerInvoiceResult,
    parsing: ParsingMeta,
    processingTimeMs: number,
  ): Promise<void> {
    const { extraction, quality, pages } = segment;
    const invoiceInfo = buildInvoiceInfo(extraction);
    const vendorInfo = buildVendorInfo(extraction);
    const customerInfo = buildCustomerInfo(extraction);
    const rawExtraction = buildRawExtraction(extraction, invoiceInfo);

    await this.invoiceRepo.storeRawExtraction(invoice.id, rawExtraction);
    invoice.raw_extraction = rawExtraction;

    const metadata = buildMetadata({
      invoiceInfo,
      vendorInfo,
      customerInfo,
      quality,
      parsing,
      pages,
      processingTimeMs,
    });

    await this.invoiceRepo.storeExtractionResults(
      invoice.id,
      metadata,
      extraction.vendorName,
      extraction.invoiceNumber,
      extraction.invoiceDate,
      extraction.totalAmount,
    );

    await this.persistLineItems(invoice.id, extraction);

    // Update in-memory record
    invoice.metadata = metadata;
    invoice.vendor_name = extraction.vendorName;
    invoice.invoice_number = extraction.invoiceNumber;
    invoice.total_amount = extraction.totalAmount;
  }

  /** Insert a new sibling invoice row for a non-root segment. */
  private async createSibling(
    root: InvoiceRecord,
    segment: PerInvoiceResult,
    parsing: ParsingMeta,
    processingTimeMs: number,
  ): Promise<void> {
    const siblingId = crypto.randomUUID();
    const { extraction, quality, pages } = segment;
    const invoiceInfo = buildInvoiceInfo(extraction);
    const vendorInfo = buildVendorInfo(extraction);
    const customerInfo = buildCustomerInfo(extraction);
    const rawExtraction = buildRawExtraction(extraction, invoiceInfo);
    const metadata = buildMetadata({
      invoiceInfo,
      vendorInfo,
      customerInfo,
      quality,
      parsing,
      pages,
      processingTimeMs,
    });

    // Insert sibling row. parent_invoice_id links siblings to the root so
    // the UI can group them and downstream steps know they came from the
    // same uploaded PDF.
    await this.invoiceRepo.insert({
      invoiceId: siblingId,
      orgId: root.org_id,
      originalFilename: root.original_filename,
      storedPath: root.stored_path,
      source: root.source,
      status: "queued",
      locationId: root.location_id,
      fileHash: root.file_hash,
      uploadedBy: root.uploaded_by,
      parentInvoiceId: root.id,
      metadata,
    });

    // Write extraction results + raw extraction on the new row.
    await this.invoiceRepo.storeRawExtraction(siblingId, rawExtraction);
    await this.invoiceRepo.storeExtractionResults(
      siblingId,
      metadata,
      extraction.vendorName,
      extraction.invoiceNumber,
      extraction.invoiceDate,
      extraction.totalAmount,
    );

    await this.persistLineItems(siblingId, extraction);
  }

  private async persistLineItems(
    invoiceId: string,
    extraction: OcrInvoiceExtraction,
  ): Promise<void> {
    if (extraction.lineItems.length === 0) return;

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
      await this.lineItemRepo.bulkUpsert(invoiceId, items);
    }
  }
}

// ---------------------------------------------------------------------------
// Helpers — shared shape-builders for root and sibling rows
// ---------------------------------------------------------------------------

function buildInvoiceInfo(e: OcrInvoiceExtraction): Record<string, unknown> {
  return {
    number: e.invoiceNumber,
    date: e.invoiceDate,
    due_date: e.dueDate,
    total: e.totalAmount,
    subtotal: e.subtotal,
    tax: e.taxAmount,
    tax_rate: e.taxRate,
    currency: e.currency,
    payment_terms: e.paymentTerms,
    purchase_order_number: e.purchaseOrderNumber,
  };
}

function buildVendorInfo(e: OcrInvoiceExtraction): Record<string, unknown> {
  return {
    name: e.vendorName,
    address: e.vendorAddress,
    phone: e.vendorPhone,
    email: e.vendorEmail,
  };
}

function buildCustomerInfo(e: OcrInvoiceExtraction): Record<string, unknown> {
  return {
    name: e.customerName,
    address: e.customerAddress,
  };
}

function buildRawExtraction(
  e: OcrInvoiceExtraction,
  invoiceInfo: Record<string, unknown>,
): Record<string, unknown> {
  const summary: Record<string, unknown> = {};
  for (const key of ["total", "subtotal", "tax"] as const) {
    const val = invoiceInfo[key];
    if (val != null) summary[key] = val;
  }
  const rawLineItems = e.lineItems.map((li) => ({
    description: li.description,
    quantity: li.quantity,
    unit_price: li.unitPrice,
    total: li.total,
    unit_of_measure: li.unitOfMeasure,
    category: li.category,
    item_code: li.itemCode,
  }));
  return {
    header: {
      ...invoiceInfo,
      ...(e.vendorName ? { vendor_name: e.vendorName } : {}),
    },
    line_items: rawLineItems,
    summary,
  };
}

function buildMetadata(args: {
  invoiceInfo: Record<string, unknown>;
  vendorInfo: Record<string, unknown>;
  customerInfo: Record<string, unknown>;
  quality: OcrQualityScore;
  parsing: ParsingMeta;
  pages: OcrPageRange;
  processingTimeMs: number;
}): Record<string, unknown> {
  return {
    "Invoice Information": args.invoiceInfo,
    "Vendor Information": args.vendorInfo,
    "Customer Information": args.customerInfo,
    extraction_method: "smart_extract",
    ocr_quality_score: args.quality.score,
    ocr_quality_issues: args.quality.issues,
    ocr_passes_used: args.quality.passesUsed,
    ocr_strategy: args.parsing.strategyUsed,
    page_count: args.parsing.pageCount,
    tables_found: args.parsing.tablesFound,
    ocr_processing_time_ms: args.processingTimeMs,
    source_pages: { start: args.pages.start, end: args.pages.end },
  };
}
