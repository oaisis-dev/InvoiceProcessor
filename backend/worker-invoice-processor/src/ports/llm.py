from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol

from pydantic import BaseModel, Field

# ---------------------------------------------------------------------------
# Pydantic schemas for Gemini structured output
# ---------------------------------------------------------------------------


class LineItemSchema(BaseModel):
    """Schema for a single invoice line item — keys match DB column names."""

    quantity: float | None = Field(None, description="Ordered/delivered quantity")
    pack: float | None = Field(None, description="Pack count")
    size: str | None = Field(None, description="Size value")
    unit: str | None = Field(None, description="Unit of measure (LB, OZ, CS, EA, GAL)")
    description: str | None = Field(None, description="Product description")
    item_code: str | None = Field(None, description="Vendor product/item code")
    unit_price: float | None = Field(None, description="Price per unit")
    extended_price: float | None = Field(None, description="Total line price")
    tax_amount: float | None = Field(None, description="Sales tax for this line item")


class InvoiceInfoSchema(BaseModel):
    number: str | None = None
    date: str | None = None
    due_date: str | None = None
    purchase_order: str | None = None
    subtotal: str | None = None
    misc_charges: str | None = None
    tax: str | None = None
    freight: str | None = None
    shipping: str | None = None
    discount: str | None = None
    total: str | None = None
    currency: str | None = Field(
        None,
        description="ISO 4217 currency code (USD, EUR, GBP, etc.)",
    )
    date_input_format: str | None = Field(
        None,
        description=(
            "Date format used on this invoice BEFORE normalization. "
            "e.g. MM/DD/YYYY, DD/MM/YYYY, DD.MM.YYYY, YYYY-MM-DD, YYYY/MM/DD"
        ),
    )
    decimal_separator: str | None = Field(
        None,
        description="Decimal separator in monetary amounts: '.' (US/UK) or ',' (European)",
    )
    thousands_separator: str | None = Field(
        None,
        description=(
            "Thousands separator in monetary amounts: "
            "',' (US/UK), '.' (European), ' ' (space), or '' (none)"
        ),
    )
    terms: str | None = None
    manifest_number: str | None = None
    delivery_type: str | None = None
    driver: str | None = None


class VendorInfoSchema(BaseModel):
    name: str | None = None
    id: str | None = None
    address: str | None = None
    phone: str | None = None
    additional_info: str | None = None
    remit_to: str | None = None


class CustomerInfoSchema(BaseModel):
    name: str | None = None
    id: str | None = None
    address: str | None = None
    phone: str | None = None
    additional_info: str | None = None


class DocumentClassificationSchema(BaseModel):
    """Document type assessment returned alongside extraction."""

    document_type: str = Field(
        "invoice",
        description=(
            "Type of document: invoice, receipt, packing_slip, purchase_order, "
            "menu, statement, credit_memo, or other"
        ),
    )
    is_invoice_confidence: float = Field(
        1.0,
        description="Confidence (0.0 to 1.0) that this document is an invoice",
    )


class InvoiceExtractionSchema(BaseModel):
    """Top-level schema passed to Gemini via response_schema."""

    invoice_information: InvoiceInfoSchema
    vendor_information: VendorInfoSchema
    customer_information: CustomerInfoSchema
    line_items: list[LineItemSchema]
    document_classification: DocumentClassificationSchema = (
        DocumentClassificationSchema()  # type: ignore[call-arg]
    )


class HeaderExtractionSchema(BaseModel):
    """Header-only schema for pass 1 of batched extraction."""

    invoice_information: InvoiceInfoSchema
    vendor_information: VendorInfoSchema
    customer_information: CustomerInfoSchema
    document_classification: DocumentClassificationSchema = (
        DocumentClassificationSchema()  # type: ignore[call-arg]
    )


class PageLineItemsSchema(BaseModel):
    """Line-items-only schema for pass 2 of batched extraction."""

    line_items: list[LineItemSchema]


# ---------------------------------------------------------------------------
# Existing dataclass contract (unchanged — used by pipeline steps)
# ---------------------------------------------------------------------------


@dataclass
class ExtractionResult:
    invoice_info: dict[str, Any]
    vendor_info: dict[str, Any]
    customer_info: dict[str, Any]
    line_items: list[dict[str, Any]]
    raw_response: str = ""
    document_type: str = "invoice"
    is_invoice_confidence: float = 1.0


@dataclass
class RepairResult:
    line_items: list[dict[str, Any]]
    raw_response: str = ""


class LlmExtractor(Protocol):
    async def extract_invoice_data(
        self, raw_text: str, page_texts: list[str] | None = None
    ) -> ExtractionResult: ...

    async def repair_line_items(
        self,
        raw_text: str,
        current_items: list[dict[str, Any]],
        invoice_total: float | None,
    ) -> RepairResult: ...


class LlmClassifier(Protocol):
    async def classify_items(
        self, items: list[dict[str, Any]]
    ) -> dict[str, str]: ...


# ---------------------------------------------------------------------------
# Multi-model extraction (Phase 2 — SmartExtractStep)
# ---------------------------------------------------------------------------


class MultiModelExtractor(Protocol):
    """Cascading multi-model extractor for the smart extraction pipeline.

    Supports both multimodal (PDF bytes → LLM) and text-based extraction,
    with automatic fallback across models.
    """

    async def extract_multimodal(
        self,
        pdf_bytes: bytes,
        page_texts: list[str] | None = None,
        table_html: list[str] | None = None,
    ) -> ExtractionResult:
        """Send PDF bytes directly to LLM for multimodal extraction."""
        ...

    async def extract_from_text(
        self,
        raw_text: str,
        page_texts: list[str] | None = None,
        table_html: list[str] | None = None,
    ) -> ExtractionResult:
        """Extract from OCR text (for scanned/image PDFs)."""
        ...

    async def extract_with_fallback(
        self,
        raw_text: str,
        page_texts: list[str] | None = None,
        pdf_bytes: bytes | None = None,
        table_html: list[str] | None = None,
    ) -> ExtractionResult:
        """Re-extract using a heavier fallback model + chain-of-thought prompt."""
        ...

    async def extract_targeted_fields(
        self,
        raw_text: str,
        fields: list[str],
    ) -> dict[str, Any]:
        """Re-extract only specific missing/invalid fields in parallel."""
        ...
