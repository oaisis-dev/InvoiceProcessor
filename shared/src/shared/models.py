from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any


@dataclass
class InvoiceRecord:
    id: str
    org_id: str
    status: str
    source: str
    original_filename: str
    stored_path: str
    file_hash: str | None = None
    location_id: str | None = None
    processing_stage: str | None = None
    vendor_name: str | None = None
    invoice_number: str | None = None
    invoice_date: str | None = None
    total_amount: float | None = None
    metadata: dict[str, Any] = field(default_factory=dict)
    raw_text: str | None = None
    confidence_scores: dict[str, Any] | None = None
    error_message: str | None = None
    progress: int = 0
    uploaded_at: datetime | None = None
    processed_at: datetime | None = None
    pdf_bytes: bytes | None = None  # in-memory PDF for pipeline (not persisted)
    page_texts: list[str] = field(default_factory=list)  # in-memory, not persisted
    page_confidences: list[float] = field(default_factory=list)  # in-memory, not persisted
    # Duplicate detection
    duplicate_status: str = "unchecked"
    duplicate_of: str | None = None
    duplicate_group_id: str | None = None
    # Total mismatch flag
    has_total_mismatch: bool = False
    # Non-invoice detection flag
    is_non_invoice: bool = False


@dataclass
class LineItem:
    id: str
    invoice_id: str
    sort_order: int
    quantity: float | None = None
    size: str | None = None
    unit: str | None = None
    description: str | None = None
    item_code: str | None = None
    unit_price: float | None = None
    extended_price: float | None = None
    tax_amount: float | None = None
    category: str | None = None
    account: int | None = None
    sub_account: int | None = None
    extra: dict[str, Any] = field(default_factory=dict)


@dataclass
class ProcessingJob:
    id: str
    invoice_id: str
    attempt: int
    status: str
    stage: str | None = None
    started_at: datetime | None = None
    completed_at: datetime | None = None
    error_message: str | None = None


@dataclass
class EmailIngestion:
    id: str
    org_id: str
    location_id: str | None
    message_id: str
    from_email: str
    subject: str
    status: str
    mark_read_status: str = "pending"
    mark_read_error: str | None = None
    marked_read_at: datetime | None = None
    attachment_count: int = 0
    error_message: str | None = None
    received_at: datetime | None = None
    processed_at: datetime | None = None


@dataclass
class EmailAttachmentRecord:
    id: str
    email_ingestion_id: str
    invoice_id: str | None
    filename: str
    status: str
    stored_path: str | None = None
    error_message: str | None = None
