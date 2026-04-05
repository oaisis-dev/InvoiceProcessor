"""Pydantic models for extraction request/response and invoice schemas."""

from __future__ import annotations

from pydantic import BaseModel, Field

# --- Invoice extraction schemas ---


class LineItem(BaseModel):
    description: str = ""
    quantity: float | None = None
    unit_price: float | None = None
    total: float | None = None
    unit_of_measure: str | None = None
    category: str | None = None
    item_code: str | None = None


class InvoiceExtraction(BaseModel):
    invoice_number: str | None = None
    invoice_date: str | None = None  # YYYY-MM-DD
    due_date: str | None = None  # YYYY-MM-DD
    vendor_name: str | None = None
    vendor_address: str | None = None
    vendor_phone: str | None = None
    vendor_email: str | None = None
    customer_name: str | None = None
    customer_address: str | None = None
    subtotal: float | None = None
    tax_amount: float | None = None
    tax_rate: float | None = None
    total_amount: float | None = None
    currency: str | None = None  # ISO 4217
    payment_terms: str | None = None
    purchase_order_number: str | None = None
    line_items: list[LineItem] = Field(default_factory=list)


# --- Quality scoring ---


class QualityScore(BaseModel):
    score: int = 100
    issues: list[str] = Field(default_factory=list)
    missing_critical: list[str] = Field(default_factory=list)
    invalid_fields: list[str] = Field(default_factory=list)
    passes_used: int = 1


# --- API request/response ---


class OrgContext(BaseModel):
    company_name: str | None = None
    known_vendors: list[str] = Field(default_factory=list)


class ExtractionRequest(BaseModel):
    file_path: str
    strategy: str = "fast"  # fast | hi_res | ocr_only
    org_context: OrgContext | None = None
    max_passes: int | None = None  # override default from config
    user_id: str | None = None


class ExtractionResult(BaseModel):
    data: InvoiceExtraction
    quality: QualityScore


class PageRange(BaseModel):
    start: int
    end: int


class PerInvoiceResult(BaseModel):
    extraction: InvoiceExtraction
    quality: QualityScore
    pages: PageRange


class ExtractionResponse(BaseModel):
    # New shape: one entry per distinct invoice detected in the PDF. Always
    # populated (single-invoice PDFs produce a 1-element array).
    invoices: list[PerInvoiceResult] = Field(default_factory=list)

    # Backward-compat: mirrors invoices[0] so existing callers that read
    # extraction/quality at the top level keep working during migration.
    extraction: InvoiceExtraction
    quality: QualityScore

    parsing: dict = Field(default_factory=dict)
    processing_time_ms: int = 0
