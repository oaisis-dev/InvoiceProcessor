/**
 * Custom error classes for the invoice processing pipeline.
 */

/** Base exception for all worker errors. */
export class WorkerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkerError";
  }
}

/** Transient error -- the message should be retried. */
export class RetryableError extends WorkerError {
  constructor(message: string) {
    super(message);
    this.name = "RetryableError";
  }
}

/** Non-transient error -- ack the message to prevent infinite retry. */
export class PermanentError extends WorkerError {
  constructor(message: string) {
    super(message);
    this.name = "PermanentError";
  }
}

/** Data validation failed -- set status to ready_for_review with error_message. */
export class InvoiceValidationError extends WorkerError {
  constructor(message: string) {
    super(message);
    this.name = "InvoiceValidationError";
  }
}

/** External provider (OCR, LLM, storage) failed -- likely transient. */
export class ProviderError extends RetryableError {
  constructor(message: string) {
    super(message);
    this.name = "ProviderError";
  }
}

/** LLM returned unparseable or empty extraction results. */
export class ExtractionError extends PermanentError {
  constructor(message: string) {
    super(message);
    this.name = "ExtractionError";
  }
}
