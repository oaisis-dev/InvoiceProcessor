// Domain
export * from "./domain/enums.js";
export * from "./domain/models.js";
export * from "./domain/exceptions.js";

// Pipeline
export type { PipelineStep } from "./pipeline/step.js";
export { ProgressTracker } from "./pipeline/progress.js";
export { InvoicePipeline } from "./pipeline/orchestrator.js";
export type { InvoicePipelineOptions } from "./pipeline/orchestrator.js";
export { StepContext } from "./pipeline/step-context.js";
export type { PerInvoiceStepContext } from "./pipeline/step-context.js";

// Ports
export type {
  OcrServicePort,
  ParseAndExtractRequest,
  ParseAndExtractResponse,
  OcrCanonicalFieldSpec,
  OcrFieldSectionType,
  OcrFieldDataType,
  OcrQualityScore,
  OcrPageRange,
  OcrDocumentType,
  PerInvoiceResult,
  RawExtraction,
  CanonicalExtraction,
  CanonicalExtractionDetails,
  LineItemCanonical,
  LineItemResult,
  LineItemInput,
  ClassificationResult,
} from "./ports/ocr-service.js";

// Adapters
export { OcrServiceClient } from "./adapters/ocr-service-client.js";

// Steps (Phase 0b deletions: RotatePdfStep + ValidateStep)
export { VerifyDocumentStep } from "./steps/verify-document.js";
export { DuplicateCheckStep, computeLockKey } from "./steps/duplicate-check.js";
export { NormalizeStep } from "./steps/normalize.js";
export type { NormalizeStepDeps } from "./steps/normalize.js";
export { SmartExtractStep } from "./steps/smart-extract.js";
export { ClassifyStep } from "./steps/classify.js";

// Utils
export {
  parseCurrency,
  parseAmount,
  parseAmountOrZero,
} from "./utils/currency.js";
export type { CurrencyParseResult } from "./utils/currency.js";
export { parseLlmOutput } from "./utils/json-parsing.js";
export {
  validateInvoiceConsistency,
  applyConsistencyFixes,
} from "./utils/cross-field-validation.js";
export {
  calculateQualityScore,
  isQualityPoor,
  getFieldsNeedingReextraction,
} from "./utils/quality.js";
export { mergeExtractionResults } from "./utils/result-merging.js";

// Vendors
export type { VendorParser } from "./vendors/base.js";
export { SyscoParser } from "./vendors/sysco.js";
export { VendorRegistry } from "./vendors/registry.js";
