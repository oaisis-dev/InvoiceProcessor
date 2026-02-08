class WorkerError(Exception):
    """Base exception for all worker errors."""


class RetryableError(WorkerError):
    """Transient error — Cloud Run should return 500 so Pub/Sub retries."""


class PermanentError(WorkerError):
    """Non-transient error — ack the message (return 200) to prevent infinite retry."""


class InvoiceValidationError(WorkerError):
    """Data validation failed — set status to ready_for_review with error_message."""


class ProviderError(RetryableError):
    """External provider (OCR, LLM, GCS) failed — likely transient."""


class ExtractionError(PermanentError):
    """LLM returned unparseable or empty extraction results."""
