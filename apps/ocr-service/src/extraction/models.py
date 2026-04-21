"""Pydantic models for extraction request/response and canonical shapes.

Phase 5b: the hardcoded `InvoiceExtraction` / `LineItem` shapes have been
removed. Worker sends `canonical_fields` on every request; the engine builds
a dynamic Pydantic schema per request (see `build_canonical_extraction_model`
at the bottom of this module) and returns its populated instance wrapped in
`ExtractionResult.dynamic_result`. Storage shapes (`RawExtraction`,
`CanonicalExtraction`, `LineItemResult`, `PerInvoiceResult`) still live here
because they describe the worker contract, not the LLM output.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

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


# ---------------------------------------------------------------------------
# Worker-facing storage shapes (Phase 0a contract, Phase 5b canonical-only)
# ---------------------------------------------------------------------------


class RawExtraction(BaseModel):
    """All literal PDF labels in one block.

    - `details` — header + summary labels keyed by the literal label string.
    - `line_items` — per-line raw labels; one dict per detected line, keyed
      by that line's printed column labels (e.g. "Qty", "Unit Price").

    Converges with the `invoices.raw_extraction` JSONB storage shape.
    """

    details: dict[str, Any] = Field(default_factory=dict)
    line_items: list[dict[str, Any]] = Field(default_factory=list)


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
    """All canonical values in one block.

    - `details` — header + summary canonical values (invoice_number, vendor_name,
      total_amount, …). Unmatched labels go into `details.extra_fields`.
    - `line_items` — per-line canonical values (description, quantity, …).
      Per-line unmatched labels go into each line's own `extra_fields`.
    - `document_type` + `is_invoice_confidence` — classifier signal for the
      whole invoice.

    Converges with the `normalized_document` JSONB storage shape.
    """

    details: CanonicalExtractionDetails = Field(default_factory=CanonicalExtractionDetails)
    line_items: list[LineItemCanonical] = Field(default_factory=list)
    document_type: DocumentType = "invoice"
    is_invoice_confidence: float = 1.0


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


SectionType = Literal["header", "summary", "line_item"]

# Data types the dynamic model factory knows how to map.
# Aligns with canonical_value_types.base_kind in the DB seed + a few aliases.
FieldDataType = Literal[
    "text",             # Python str
    "string",           # alias of text (system seed uses "string")
    "number",           # Python float
    "currency_amount",  # Python float
    "date",             # ISO 8601 string, validated at app layer
    "boolean",          # Python bool
    "enum",             # Python str
]


class CanonicalFieldSpec(BaseModel):
    """One canonical field description sent by the worker to OCR (Phase 5a).

    Collected from `system_canonical_fields ∪ org_canonical_fields` + joined
    term-mapping aliases. OCR builds a dynamic Pydantic model from the list,
    injects the alias hints into the prompt, and uses the model as Gemini's
    `response_schema`.
    """

    field_key: str
    display_name: str
    section_type: SectionType
    data_type: FieldDataType
    aliases: list[str] = Field(default_factory=list)


class ExtractionRequest(BaseModel):
    file_path: str
    strategy: str = "fast"  # fast | hi_res | ocr_only
    org_context: OrgContext | None = None
    user_id: str | None = None
    # Worker-supplied merged system ∪ org canonical fields + aggregated aliases.
    # OCR builds a dynamic response_schema from this; required on every request.
    canonical_fields: list[CanonicalFieldSpec] | None = None


class ExtractionResult(BaseModel):
    """Internal engine output.

    `dynamic_result` holds the dumped dict from the dynamic Pydantic instance
    (already shaped as the `PerInvoiceResult` body minus `quality` / `pages`).
    On Gemini failure it's `None` — caller surfaces degraded-run telemetry via
    `quality.score == 0`.
    """

    quality: QualityScore
    dynamic_result: dict[str, Any] | None = None


class PageRange(BaseModel):
    start: int
    end: int


class PerInvoiceResult(BaseModel):
    """One detected invoice's output — flat two-block shape.

        PerInvoiceResult:
          - raw:       { details, line_items }   (literal PDF labels)
          - canonical: { details, line_items,     (canonical values)
                         document_type, is_invoice_confidence }
          - quality
          - pages

    Each block converges with the DB storage shape it feeds
    (raw → invoices.raw_extraction JSONB, canonical → normalized_document
    JSONB + invoice_line_items rows via bulk upsert).
    """

    raw: RawExtraction = Field(default_factory=RawExtraction)
    canonical: CanonicalExtraction = Field(default_factory=CanonicalExtraction)
    quality: QualityScore = Field(default_factory=QualityScore)
    pages: PageRange


class ExtractionResponse(BaseModel):
    """One entry per distinct invoice detected in the PDF."""

    invoices: list[PerInvoiceResult] = Field(default_factory=list)

    parsing: dict = Field(default_factory=dict)
    processing_time_ms: int = 0


# ---------------------------------------------------------------------------
# Phase 5a/5b — Dynamic model factory
# ---------------------------------------------------------------------------
#
# When the worker supplies `canonical_fields` in the request, OCR builds a
# Pydantic model whose shape mirrors the static CanonicalExtraction but with
# a caller-driven field set per section. `ExtractionEngine.extract()` uses
# the factory output as Gemini's response_schema on the dynamic-path branch;
# main.py then lifts the dumped dict directly into PerInvoiceResult.


from pydantic import create_model  # noqa: E402 — keep factory imports grouped here

# Map each FieldDataType to the Python type used in the dynamic model.
# Dates come through as ISO 8601 strings; app-layer validation stays optional.
_DATA_TYPE_TO_PYTHON: dict[str, type] = {
    "text": str,
    "string": str,
    "enum": str,
    "date": str,  # YYYY-MM-DD
    "number": float,
    "currency_amount": float,
    "boolean": bool,
}


def _python_type_for(data_type: str) -> type:
    py = _DATA_TYPE_TO_PYTHON.get(data_type)
    if py is None:
        raise ValueError(
            f"Unsupported data_type '{data_type}' for dynamic canonical field. "
            f"Expected one of: {sorted(_DATA_TYPE_TO_PYTHON)}"
        )
    return py


class RawLabelEntry(BaseModel):
    """One literal PDF label → value pair.

    Modeling raw labels as a list of typed pairs (rather than a freeform
    `dict[str, Any]`) works around a Gemini structured-output limitation:
    `additionalProperties: true` gets stripped by `_clean_schema_for_gemini`,
    leaving `{type: object}` with no declared properties — Gemini then has
    no way to write keys and returns `{}`. A list-of-pairs is a fully
    concrete schema the model populates reliably. Used for both raw label
    capture AND `extra_fields` on the dynamic model.

    `main.py` folds the list back into a `{label: value}` dict before
    storing so the worker contract (`dict[str, Any]`) is unchanged.
    """

    label: str
    value: str | None = None


def _build_dynamic_section(
    model_name: str,
    specs: list[CanonicalFieldSpec],
) -> type[BaseModel]:
    """Build a Pydantic model with one Optional[T] field per spec, plus extra_fields.

    `extra_fields` uses the same list-of-pairs pattern as raw labels: a
    freeform `dict[str, Any]` gets stripped by `_clean_schema_for_gemini`
    (additionalProperties removed) into an object with no declared
    properties, which Gemini consistently returns as `{}`. Modeling as
    `list[RawLabelEntry]` gives Gemini a concrete schema it can populate
    for unmatched PDF labels. main.py folds the list back into a dict
    before passing to the worker so the static worker-facing shape
    (`extra_fields: dict[str, Any]`) is unchanged.
    """
    field_defs: dict[str, tuple[Any, Any]] = {}
    for spec in specs:
        py_type = _python_type_for(spec.data_type)
        # Optional[py_type] with default None.
        field_defs[spec.field_key] = (py_type | None, None)
    field_defs["extra_fields"] = (
        list[RawLabelEntry],
        Field(default_factory=list),
    )
    # extra='allow' matches the static CanonicalExtractionDetails behaviour.
    return create_model(  # type: ignore[call-overload,no-any-return]
        model_name,
        __config__=ConfigDict(extra="allow"),
        **field_defs,
    )


def build_canonical_extraction_model(
    specs: list[CanonicalFieldSpec],
) -> type[BaseModel]:
    """Build a dynamic Pydantic model from a spec list for Gemini's response_schema.

    Shape mirrors PerInvoiceResult minus quality/pages — two top-level blocks:
        {
          raw: {
            details:    [...RawLabelEntry],       # list-of-pairs; main.py folds to dict
            line_items: [[...RawLabelEntry], ...] # one list-of-pairs per line
          },
          canonical: {
            details:    { ...canonical field_keys + extra_fields },
            line_items: [{ ...canonical field_keys + extra_fields }, ...],
            document_type,
            is_invoice_confidence
          }
        }

    Raw lists-of-pairs work around Gemini's structured-output limitation on
    freeform-object schemas (see RawLabelEntry docstring). `main.py` folds
    them back into `{label: value}` dicts before the worker hand-off so the
    worker contract is `raw.details: dict` / `raw.line_items: list[dict]`.
    """
    header_summary = [
        s for s in specs if s.section_type in ("header", "summary")
    ]
    line_item_specs = [s for s in specs if s.section_type == "line_item"]

    details_model = _build_dynamic_section(
        "DynamicCanonicalExtractionDetails",
        header_summary,
    )
    line_item_model = _build_dynamic_section(
        "DynamicLineItemCanonical",
        line_item_specs,
    )

    # Raw block: all literal PDF labels.
    # `details`    = header+summary labels (one list of pairs)
    # `line_items` = per-line labels (one list of pairs per line)
    dynamic_raw = create_model(
        "DynamicRaw",
        details=(list[RawLabelEntry], Field(default_factory=list)),
        line_items=(
            list[list[RawLabelEntry]],
            Field(default_factory=list),
        ),
    )

    # Canonical block: all typed values + classifier signal.
    dynamic_canonical = create_model(  # type: ignore[call-overload]
        "DynamicCanonical",
        __config__=ConfigDict(extra="allow"),
        details=(details_model, Field(default_factory=details_model)),
        line_items=(list[line_item_model], Field(default_factory=list)),  # type: ignore[valid-type]
        document_type=(DocumentType, "invoice"),
        is_invoice_confidence=(float, 1.0),
    )

    raw_field: tuple[Any, Any] = (
        dynamic_raw,
        Field(default_factory=dynamic_raw),
    )
    canonical_field: tuple[Any, Any] = (
        dynamic_canonical,
        Field(default_factory=dynamic_canonical),
    )
    return create_model(  # type: ignore[call-overload,no-any-return]
        "DynamicPerInvoiceExtraction",
        __config__=ConfigDict(extra="allow"),
        raw=raw_field,
        canonical=canonical_field,
    )
