/**
 * Domain models for the invoice processing pipeline.
 *
 * Re-exports shared models and adds pipeline-specific types (ParsedDocument,
 * quality scoring, extraction results).
 */

export type {
  InvoiceRecord,
  LineItem,
  ProcessingJob,
  EmailIngestion,
  EmailAttachmentRecord,
} from "@invoiceprocessor/shared";

import type { LayoutRegion } from "./enums.js";

// ---------------------------------------------------------------------------
// Parsed document (pre-processing output)
// ---------------------------------------------------------------------------

export interface LayoutElement {
  region: LayoutRegion;
  text: string;
  pageNumber: number;
  html: string | null;
}

export interface ParsedDocument {
  rawText: string;
  tableHtml: string[];
  layoutElements: LayoutElement[];
  isTextBased: boolean;
  pageCount: number;
  pageTexts: string[];
  confidence: number;
  pageConfidences: number[];
}

// ---------------------------------------------------------------------------
// Quality scoring
// ---------------------------------------------------------------------------

export interface QualityScore {
  score: number;
  issues: string[];
  missingCriticalFields: string[];
  invalidFields: string[];
}

export interface ConsistencyIssue {
  field: string;
  issue: string;
  severity: "error" | "warning";
}

export interface FieldFix {
  field: string;
  value: unknown;
  reason: string;
}

export interface ConsistencyResult {
  isValid: boolean;
  issues: ConsistencyIssue[];
  suggestedFixes: FieldFix[];
}

// ---------------------------------------------------------------------------
// Extraction results
// ---------------------------------------------------------------------------

export interface ExtractionResult {
  invoiceInfo: Record<string, unknown>;
  vendorInfo: Record<string, unknown>;
  customerInfo: Record<string, unknown>;
  lineItems: Record<string, unknown>[];
  rawResponse: string;
  documentType: string;
  isInvoiceConfidence: number;
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

export interface PubSubMessage {
  invoiceId: string;
  orgId: string;
  attempt: number;
  source: string;
}
