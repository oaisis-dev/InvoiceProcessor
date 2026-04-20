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

// ---------------------------------------------------------------------------
// Legacy flat shape (Phase 0a back-compat alias — removed in Phase 5b)
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Phase 0a shapes (raw / canonical split at invoice + per-line levels)
//
// Property names are snake_case here because they ARE the canonical field_keys
// (matching system_canonical_fields.field_key + invoice_line_items columns).
// The adapter maps from the OCR JSON's snake_case with near-zero transformation.
// ---------------------------------------------------------------------------

export type OcrDocumentType =
  | "invoice"
  | "receipt"
  | "purchase_order"
  | "quote"
  | "statement"
  | "credit_memo"
  | "other";

/**
 * Header + summary canonical values, flat-merged by field_key. Section
 * (header vs summary) is metadata on canonical_fields.section_type — not
 * expressed in the storage shape.
 */
export interface CanonicalExtractionDetails {
  // Header-section canonical fields (per system_canonical_fields seed + legacy fallback).
  invoice_number?: string | null;
  invoice_date?: string | null;
  due_date?: string | null;
  vendor_name?: string | null;
  vendor_address?: string | null;
  vendor_phone?: string | null;
  vendor_email?: string | null;
  customer_name?: string | null;
  customer_address?: string | null;
  currency?: string | null;
  payment_terms?: string | null;
  purchase_order_number?: string | null;

  // Summary-section canonical fields.
  subtotal_amount?: number | null;
  tax_amount?: number | null;
  tax_rate?: number | null;
  total_amount?: number | null;
  freight_amount?: number | null;
  shipping_amount?: number | null;
  discount_amount?: number | null;

  // Labels from the PDF that didn't match any canonical field.
  extra_fields: Record<string, unknown>;

  // Org-added canonical fields surface here via the `extra='allow'` path on
  // the Pydantic model. Index signature lets TS accept them.
  [customFieldKey: string]: unknown;
}

/**
 * Per-line canonical values. Keys match invoice_line_items DB columns.
 */
export interface LineItemCanonical {
  description?: string | null;
  quantity?: number | null;
  unit_price?: number | null;
  extended_price?: number | null;
  unit?: string | null;
  item_code?: string | null;
  /** Per-line tax (distinct from summary `tax_amount` on CanonicalExtractionDetails). */
  tax_amount?: number | null;
  extra_fields: Record<string, unknown>;
  [customFieldKey: string]: unknown;
}

/**
 * Header + summary canonical extraction + document classifier signal.
 * Line items live outside this struct on PerInvoiceResult.line_items[].
 */
export interface CanonicalExtraction {
  details: CanonicalExtractionDetails;
  document_type: OcrDocumentType;
  is_invoice_confidence: number;
}

/**
 * Header + summary literal PDF labels. Audit-only. Per-line raw labels live on
 * each LineItemResult.raw_extraction.
 */
export interface RawExtraction {
  details: Record<string, unknown>;
}

/**
 * One line item. Mirrors the top-level shape: each line has its own raw +
 * canonical split. raw_extraction is the literal PDF labels for THIS line;
 * canonical_extraction is the DB-column-keyed values for THIS line.
 */
export interface LineItemResult {
  raw_extraction: Record<string, unknown>;
  canonical_extraction: LineItemCanonical;
}

export interface PerInvoiceResult {
  // Phase 0a primary shape — raw/canonical split at invoice level.
  raw_extraction: RawExtraction;
  canonical_extraction: CanonicalExtraction;

  // Per-line raw/canonical split (each line_items[i] mirrors the top-level shape).
  line_items: LineItemResult[];

  quality: OcrQualityScore;
  pages: OcrPageRange;

  /** @deprecated Legacy flat alias — kept one release, removed in Phase 5b. */
  extraction: OcrInvoiceExtraction;
}

export interface ParseAndExtractResponse {
  /**
   * One entry per distinct invoice detected in the uploaded PDF. Always
   * populated; single-invoice PDFs produce a 1-element array.
   */
  invoices: PerInvoiceResult[];

  /** @deprecated Mirrors invoices[0].extraction (legacy flat shape). Removed in Phase 5b. */
  extraction: OcrInvoiceExtraction;
  /** @deprecated Mirrors invoices[0].quality. Removed in Phase 5b. */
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
