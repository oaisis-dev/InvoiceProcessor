from enum import StrEnum


class InvoiceStatus(StrEnum):
    uploaded = "uploaded"
    queued = "queued"
    processing = "processing"
    ready_for_review = "ready_for_review"
    failed = "failed"
    cancelled = "cancelled"
    approved = "approved"
    exported = "exported"


class ProcessingStage(StrEnum):
    rotate_pdf = "rotate_pdf"
    ocr = "ocr"
    extraction = "extraction"
    verification = "verification"
    duplicate_check = "duplicate_check"
    validation = "validation"
    classification = "classification"


class JobStatus(StrEnum):
    pending = "pending"
    running = "running"
    completed = "completed"
    failed = "failed"


class Source(StrEnum):
    web_upload = "web_upload"
    email = "email"


class EmailIngestionStatus(StrEnum):
    received = "received"
    processing = "processing"
    completed = "completed"
    failed = "failed"


class EmailAttachmentStatus(StrEnum):
    pending = "pending"
    queued = "queued"
    skipped = "skipped"
    failed = "failed"
