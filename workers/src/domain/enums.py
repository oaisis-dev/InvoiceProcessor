from enum import Enum


class InvoiceStatus(str, Enum):
    uploaded = "uploaded"
    queued = "queued"
    processing = "processing"
    ready_for_review = "ready_for_review"
    failed = "failed"
    cancelled = "cancelled"
    approved = "approved"
    exported = "exported"


class ProcessingStage(str, Enum):
    ocr = "ocr"
    extraction = "extraction"
    validation = "validation"
    classification = "classification"


class JobStatus(str, Enum):
    pending = "pending"
    running = "running"
    completed = "completed"
    failed = "failed"


class Source(str, Enum):
    web_upload = "web_upload"
    email = "email"


class EmailIngestionStatus(str, Enum):
    received = "received"
    processing = "processing"
    completed = "completed"
    failed = "failed"


class EmailAttachmentStatus(str, Enum):
    pending = "pending"
    queued = "queued"
    skipped = "skipped"
    failed = "failed"
