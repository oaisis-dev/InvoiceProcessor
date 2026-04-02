/**
 * OcrServicePort -- interface for the external OCR/extraction service.
 *
 * This is a hexagonal-architecture port that the adapter (ocr-service-client)
 * implements. Pipeline steps depend only on this interface.
 */

// ---------------------------------------------------------------------------
// Request / Response types
// ---------------------------------------------------------------------------

export interface RotatePdfRequest {
  pdfUrl: string;
}

export interface RotatePdfResponse {
  correctedUrl: string;
  wasRotated: boolean;
}

export interface ExtractionRequest {
  pdfUrl: string;
  pageCount: number;
}

export interface ExtractionResult {
  invoiceInfo: Record<string, unknown>;
  vendorInfo: Record<string, unknown>;
  customerInfo: Record<string, unknown>;
  lineItems: Record<string, unknown>[];
  rawResponse: string;
  documentType: string;
  isInvoiceConfidence: number;
}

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
  /** Detect and correct PDF rotation. */
  rotatePdf(pdfUrl: string): Promise<RotatePdfResponse>;

  /** Extract structured invoice data from a PDF. */
  extractInvoice(
    pdfUrl: string,
    pageCount: number,
  ): Promise<ExtractionResult>;

  /** Classify line items into categories. */
  classifyLineItems(
    items: LineItemInput[],
  ): Promise<ClassificationResult[]>;
}
