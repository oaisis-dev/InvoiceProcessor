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
    normalization = "normalization"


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


class NormalizationStatus(StrEnum):
    pending = "pending"
    completed = "completed"
    failed = "failed"
    skipped = "skipped"


class SectionType(StrEnum):
    header = "header"
    line_item = "line_item"
    summary = "summary"


class MatchMode(StrEnum):
    exact = "exact"
    contains = "contains"
    regex = "regex"
    normalized_exact = "normalized_exact"


class MatchSource(StrEnum):
    description = "description"
    item_code = "item_code"
    section = "section"


class RecommendationStatus(StrEnum):
    pending = "pending"
    resolved = "resolved"
    dismissed = "dismissed"


class SystemRecommendationStatus(StrEnum):
    pending = "pending"
    promoted = "promoted"
    dismissed = "dismissed"


class RecommendationType(StrEnum):
    field_mapping = "field_mapping"
    setting_hint = "setting_hint"
    parse_failure = "parse_failure"


class RecommendationSource(StrEnum):
    pipeline = "pipeline"
    reviewer_correction = "reviewer_correction"


class OrgConfigSource(StrEnum):
    admin = "admin"
    org_admin_approved = "org_admin_approved"
