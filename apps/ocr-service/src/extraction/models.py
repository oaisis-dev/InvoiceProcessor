"""Pydantic models for extraction request/response and invoice schemas."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

# ---------------------------------------------------------------------------
# Invoice extraction schemas
# ---------------------------------------------------------------------------
#
# Phase 0a introduces a two-tier response shape:
#   - InvoiceExtraction — the LLM's direct output. Kept for the multi-pass
#     engine flow (quality scoring, confidence-weighted merge, math fixes).
#     Now carries classifier + raw_labels + extra_fields.
#   - RawExtraction / CanonicalExtraction — storage-ready shapes the worker
#     persists. Derived from InvoiceExtraction via helpers at the bottom of
#     this module.
#
# This split lets the existing extraction machinery keep working while
# adding the new output shape the worker expects.


# Document types the classifier may emit.
DocumentType = Literal[
    "invoice",
    "receipt",
    "purchase_order",
    "quote",
    "statement",
    "credit_memo",
    "other",
]


class LineItem(BaseModel):
    """Line item emitted by the LLM. Carries raw labels + extras alongside canonical keys."""

    model_config = ConfigDict(extra="allow")

    description: str = ""
    quantity: float | None = None
    unit_price: float | None = None
    total: float | None = None  # worker renames to `extended_price` in canonical shape
    unit_of_measure: str | None = None  # worker renames to `unit`
    category: str | None = None
    item_code: str | None = None

    # Phase 0a additions:
    raw_labels: dict[str, Any] = Field(default_factory=dict)
    extra_fields: dict[str, Any] = Field(default_factory=dict)


class InvoiceExtraction(BaseModel):
    """Direct LLM output. Multi-pass engine populates this; worker receives it
    transformed via to_raw_extraction() / to_canonical_extraction()."""

    model_config = ConfigDict(extra="allow")

    invoice_number: str | None = None
    invoice_date: str | None = None  # YYYY-MM-DD (LLM canonicalises per Shift D)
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

    # Phase 0a — classifier signal (Shift E).
    document_type: DocumentType = "invoice"
    is_invoice_confidence: float = 1.0

    # Phase 0a — raw labels (literal keys as printed) + extras (labels outside schema).
    # raw_labels applies to header + summary fields; line-item raw labels live on each LineItem.
    raw_labels: dict[str, Any] = Field(default_factory=dict)
    extra_fields: dict[str, Any] = Field(default_factory=dict)


# ---------------------------------------------------------------------------
# Worker-facing storage shapes (Phase 0a contract)
# ---------------------------------------------------------------------------


class RawExtraction(BaseModel):
    """Literal PDF labels → values for header + summary regions only.

    Line-item raw labels live per-line on LineItemResult (see below) to mirror the
    top-level raw/canonical split at each line. This keeps the "literal vs canonical"
    symmetry consistent at every level of the response.
    """

    details: dict[str, Any] = Field(default_factory=dict)


class CanonicalExtractionDetails(BaseModel):
    """Flat header + summary canonical values. Section is metadata on canonical_fields."""

    model_config = ConfigDict(extra="allow")

    # Header section (per system_canonical_fields seed + legacy fallback).
    invoice_number: str | None = None
    invoice_date: str | None = None
    due_date: str | None = None
    vendor_name: str | None = None
    vendor_address: str | None = None
    vendor_phone: str | None = None
    vendor_email: str | None = None
    customer_name: str | None = None
    customer_address: str | None = None
    currency: str | None = None
    payment_terms: str | None = None
    purchase_order_number: str | None = None

    # Summary section.
    subtotal_amount: float | None = None
    tax_amount: float | None = None
    tax_rate: float | None = None
    total_amount: float | None = None

    # Unbound labels from header + summary regions.
    extra_fields: dict[str, Any] = Field(default_factory=dict)


class LineItemCanonical(BaseModel):
    """Per-line canonical values. Keys match invoice_line_items DB columns."""

    model_config = ConfigDict(extra="allow")

    description: str | None = None
    quantity: float | None = None
    unit_price: float | None = None
    extended_price: float | None = None
    unit: str | None = None
    item_code: str | None = None
    tax_amount: float | None = None  # per-line tax (distinct from summary tax)
    extra_fields: dict[str, Any] = Field(default_factory=dict)


class CanonicalExtraction(BaseModel):
    """Canonical, platform-ready extraction for header + summary regions only.

    Line-item canonical values live per-line on LineItemResult (see below).
    `document_type` + `is_invoice_confidence` stay here because they describe
    the whole document, not any one line.
    """

    details: CanonicalExtractionDetails = Field(default_factory=CanonicalExtractionDetails)

    document_type: DocumentType = "invoice"
    is_invoice_confidence: float = 1.0


class LineItemResult(BaseModel):
    """One line item with its own raw/canonical split — mirrors the top-level shape.

    - raw_extraction: literal PDF labels as printed (audit trail per line).
    - canonical_extraction: canonical values keyed by invoice_line_items DB columns.
    """

    raw_extraction: dict[str, Any] = Field(default_factory=dict)
    canonical_extraction: LineItemCanonical = Field(default_factory=LineItemCanonical)


# ---------------------------------------------------------------------------
# Quality scoring
# ---------------------------------------------------------------------------


class QualityScore(BaseModel):
    score: int = 100
    issues: list[str] = Field(default_factory=list)
    missing_critical: list[str] = Field(default_factory=list)
    invalid_fields: list[str] = Field(default_factory=list)
    passes_used: int = 1


# ---------------------------------------------------------------------------
# API request/response
# ---------------------------------------------------------------------------


class OrgContext(BaseModel):
    company_name: str | None = None
    known_vendors: list[str] = Field(default_factory=list)


class ExtractionRequest(BaseModel):
    file_path: str
    strategy: str = "fast"  # fast | hi_res | ocr_only
    org_context: OrgContext | None = None
    max_passes: int | None = None  # override default from config
    user_id: str | None = None
    # canonical_fields will be added in Phase 5a (dynamic schema).


class ExtractionResult(BaseModel):
    """Internal engine output. Carries InvoiceExtraction for back-compat +
    the derived canonical + raw shapes for the worker contract."""

    data: InvoiceExtraction
    quality: QualityScore


class PageRange(BaseModel):
    start: int
    end: int


class PerInvoiceResult(BaseModel):
    """One detected invoice's output. New worker-facing shape (Phase 0a).

    Structure mirrors at every level:
      PerInvoiceResult:
        - raw_extraction (header+summary literal labels)
        - canonical_extraction (header+summary canonical values + classifier)
        - line_items[]: each item carries its OWN raw_extraction + canonical_extraction
    """

    # Header + summary regions — raw + canonical split.
    raw_extraction: RawExtraction = Field(default_factory=RawExtraction)
    canonical_extraction: CanonicalExtraction = Field(default_factory=CanonicalExtraction)

    # Per-line raw + canonical. Each element mirrors the top-level shape.
    line_items: list[LineItemResult] = Field(default_factory=list)

    quality: QualityScore = Field(default_factory=QualityScore)
    pages: PageRange

    # Backward-compat alias (deprecated — removed in Phase 5b).
    # Callers still reading `invoices[i].extraction` (flat old shape) keep working.
    extraction: InvoiceExtraction = Field(default_factory=InvoiceExtraction)


class ExtractionResponse(BaseModel):
    # New shape: one entry per distinct invoice detected in the PDF.
    invoices: list[PerInvoiceResult] = Field(default_factory=list)

    # Backward-compat aliases: mirror invoices[0].extraction / quality at the top level
    # for callers on the old response shape. Removed in Phase 5b.
    extraction: InvoiceExtraction = Field(default_factory=InvoiceExtraction)
    quality: QualityScore = Field(default_factory=QualityScore)

    parsing: dict = Field(default_factory=dict)
    processing_time_ms: int = 0


# ---------------------------------------------------------------------------
# Helpers — transform InvoiceExtraction → new worker contract shapes
# ---------------------------------------------------------------------------


# Field-rename map from InvoiceExtraction (LLM output) → CanonicalExtractionDetails.
# Keys that need renaming live here; identity-mapped keys omitted.
_DETAILS_FIELD_RENAMES = {
    "subtotal": "subtotal_amount",
}

# Fields on InvoiceExtraction that flow into CanonicalExtractionDetails.
# Excludes line_items (handled separately) and meta keys (document_type, etc.).
_INVOICE_DETAIL_FIELDS = {
    "invoice_number",
    "invoice_date",
    "due_date",
    "vendor_name",
    "vendor_address",
    "vendor_phone",
    "vendor_email",
    "customer_name",
    "customer_address",
    "subtotal",
    "tax_amount",
    "tax_rate",
    "total_amount",
    "currency",
    "payment_terms",
    "purchase_order_number",
}

# Line-item rename map: LineItem → LineItemCanonical.
_LINE_ITEM_FIELD_RENAMES = {
    "total": "extended_price",
    "unit_of_measure": "unit",
}

# Line-item fields that flow into LineItemCanonical.
_LINE_ITEM_DETAIL_FIELDS = {
    "description",
    "quantity",
    "unit_price",
    "total",
    "unit_of_measure",
    "item_code",
}


def to_canonical_extraction(inv: InvoiceExtraction) -> CanonicalExtraction:
    """Transform InvoiceExtraction → CanonicalExtraction (header + summary only).

    Applies field renames (subtotal → subtotal_amount). Line items are produced
    separately by to_line_item_results().
    """
    details_kwargs: dict[str, Any] = {}
    for src_key in _INVOICE_DETAIL_FIELDS:
        value = getattr(inv, src_key, None)
        if value is None:
            continue
        dest_key = _DETAILS_FIELD_RENAMES.get(src_key, src_key)
        details_kwargs[dest_key] = value

    details_kwargs["extra_fields"] = dict(inv.extra_fields)

    return CanonicalExtraction(
        details=CanonicalExtractionDetails(**details_kwargs),
        document_type=inv.document_type,
        is_invoice_confidence=inv.is_invoice_confidence,
    )


def to_raw_extraction(inv: InvoiceExtraction) -> RawExtraction:
    """Transform InvoiceExtraction.raw_labels → RawExtraction (header + summary literal labels).

    Per-line raw labels are produced separately by to_line_item_results().
    """
    return RawExtraction(details=dict(inv.raw_labels))


def to_line_item_results(inv: InvoiceExtraction) -> list[LineItemResult]:
    """Transform InvoiceExtraction.line_items → list[LineItemResult].

    Each LineItemResult carries both the raw (literal PDF labels) and the canonical
    (DB-column-keyed) view of one line — mirroring the top-level raw/canonical split.
    """
    results: list[LineItemResult] = []
    for li in inv.line_items:
        canon_kwargs: dict[str, Any] = {}
        for src_key in _LINE_ITEM_DETAIL_FIELDS:
            value = getattr(li, src_key, None)
            if value is None:
                continue
            dest_key = _LINE_ITEM_FIELD_RENAMES.get(src_key, src_key)
            canon_kwargs[dest_key] = value
        canon_kwargs["extra_fields"] = dict(li.extra_fields)

        results.append(
            LineItemResult(
                raw_extraction=dict(li.raw_labels),
                canonical_extraction=LineItemCanonical(**canon_kwargs),
            )
        )
    return results
