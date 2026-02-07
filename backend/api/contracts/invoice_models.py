from enum import Enum
from typing import Any

from pydantic import BaseModel, Field


class InvoiceStatus(str, Enum):
    uploaded = "uploaded"
    queued = "queued"
    processing = "processing"
    ready_for_review = "ready_for_review"
    failed = "failed"
    cancelled = "cancelled"
    approved = "approved"
    exported = "exported"


class ConfidenceLevel(str, Enum):
    high = "high"
    medium = "medium"
    low = "low"


class DashboardStats(BaseModel):
    total_invoices: int
    processed_today: int
    pending_review: int
    approved: int
    failed: int
    processing: int
    queued: int
    uploaded: int
    cancelled: int
    exported: int
    total_amount: float | None = None
    avg_processing_time_minutes: float | None = None


class InvoiceSummary(BaseModel):
    id: str
    invoice_id: str
    vendor_name: str | None = None
    invoice_date: str | None = None
    total_amount: float | None = None
    status: InvoiceStatus
    confidence: ConfidenceLevel | None = None


class InvoiceDetail(InvoiceSummary):
    metadata: dict[str, Any] | None = None
    line_items: list[dict[str, Any]] = Field(default_factory=list)
    original_filename: str | None = None
    stored_filename: str | None = None
    processing_stage: str | None = None
    error_message: str | None = None


class ProcessingHistoryRecord(BaseModel):
    id: str
    invoice_id: str
    vendor_name: str | None = None
    invoice_date: str | None = None
    processed_at: str | None = None
    total_amount: float | None = None
    confidence: ConfidenceLevel | None = None
    status: InvoiceStatus
    destination: str | None = None


class InvoiceStatusPayload(BaseModel):
    id: str
    status: InvoiceStatus
    processing_stage: str | None = None
    error_message: str | None = None


class UploadResultItem(BaseModel):
    id: str | None = None
    file_id: str | None = None
    filename: str
    status: InvoiceStatus
    reason: str | None = None


class UploadResult(BaseModel):
    accepted: int
    rejected: int
    results: list[UploadResultItem]


class ApproveResult(BaseModel):
    id: str
    status: InvoiceStatus


class UpdateResult(BaseModel):
    updated: bool
    modified_count: int
