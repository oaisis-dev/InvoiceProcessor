/**
 * OcrServicePort -- interface for the external OCR/extraction service.
 *
 * This is a hexagonal-architecture port that the adapter (ocr-service-client)
 * implements. Pipeline steps depend only on this interface.
 *
 * Maps to the real OCR service's POST /parse-and-extract endpoint.
 */

// ---------------------------------------------------------------------------
// Request / Response types
// ---------------------------------------------------------------------------

export interface ParseAndExtractRequest {
  /** Path to PDF in Supabase Storage (e.g. "invoices/abc123.pdf"). */
  filePath: string;
  /** Parsing strategy: "fast" (local Unstructured), "hi_res" or "ocr_only" (LlamaParse). */
  strategy?: "fast" | "hi_res" | "ocr_only";
  /** Optional org context for better extraction. */
  orgContext?: {
    companyName?: string;
    knownVendors?: string[];
  };
  /** Override default max extraction passes. */
  maxPasses?: number;
  /** User ID for logging/tail sampling. */
  userId?: string;
}

export interface OcrLineItem {
  description: string;
  quantity: number | null;
  unitPrice: number | null;
  total: number | null;
  unitOfMeasure: string | null;
  category: string | null;
  itemCode: string | null;
}

export interface OcrInvoiceExtraction {
  invoiceNumber: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
  vendorName: string | null;
  vendorAddress: string | null;
  vendorPhone: string | null;
  vendorEmail: string | null;
  customerName: string | null;
  customerAddress: string | null;
  subtotal: number | null;
  taxAmount: number | null;
  taxRate: number | null;
  totalAmount: number | null;
  currency: string | null;
  paymentTerms: string | null;
  purchaseOrderNumber: string | null;
  lineItems: OcrLineItem[];
}

export interface OcrQualityScore {
  score: number;
  issues: string[];
  missingCritical: string[];
  invalidFields: string[];
  passesUsed: number;
}

export interface OcrPageRange {
  start: number;
  end: number;
}

export interface PerInvoiceResult {
  extraction: OcrInvoiceExtraction;
  quality: OcrQualityScore;
  pages: OcrPageRange;
}

export interface ParseAndExtractResponse {
  /**
   * One entry per distinct invoice detected in the uploaded PDF. Always
   * populated; single-invoice PDFs produce a 1-element array.
   */
  invoices: PerInvoiceResult[];

  /** @deprecated Mirrors invoices[0] — will be removed once all callers read invoices[]. */
  extraction: OcrInvoiceExtraction;
  /** @deprecated Mirrors invoices[0] — will be removed once all callers read invoices[]. */
  quality: OcrQualityScore;

  parsing: {
    strategyUsed: string;
    pageCount: number;
    tablesFound: number;
    segmentCount?: number;
  };
  processingTimeMs: number;
}

// ---------------------------------------------------------------------------
// Kept for backward compat -- ClassifyStep still uses these
// ---------------------------------------------------------------------------

export interface LineItemInput {
  itemCode: string;
  description: string;
}

export interface ClassificationResult {
  itemCode: string;
  category: string;
}

// ---------------------------------------------------------------------------
// Port interface
// ---------------------------------------------------------------------------

export interface OcrServicePort {
  /** Parse a PDF and extract structured invoice data (single call). */
  parseAndExtract(
    request: ParseAndExtractRequest,
  ): Promise<ParseAndExtractResponse>;

  /** Classify line items into categories (separate endpoint, optional). */
  classifyLineItems(
    items: LineItemInput[],
  ): Promise<ClassificationResult[]>;
}
