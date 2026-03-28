"""Confidence-weighted merging of two extraction results.

Adapted from midday's packages/documents/src/utils/merging.ts.
When multiple LLM passes produce results, this module merges them
field-by-field, preferring non-null values and weighting by confidence.
"""

from __future__ import annotations

from typing import Any

from src.ports.llm import ExtractionResult


def _is_empty(value: Any) -> bool:
    """Check if a value should be considered 'empty' for merging purposes."""
    if value is None:
        return True
    if isinstance(value, str) and not value.strip():
        return True
    if isinstance(value, (int, float)) and value == 0:
        return True
    return False


def _pick_best(
    primary: Any,
    secondary: Any,
    primary_confidence: float,
    secondary_confidence: float,
) -> Any:
    """Pick the better value between two candidates.

    Rules (in priority order):
    1. If only one is non-empty, use it.
    2. If both are non-empty, prefer the one from the higher-confidence source.
    3. For strings, prefer longer values (more detail).
    """
    p_empty = _is_empty(primary)
    s_empty = _is_empty(secondary)

    if p_empty and s_empty:
        return primary
    if p_empty:
        return secondary
    if s_empty:
        return primary

    # Both non-empty: use confidence
    if secondary_confidence > primary_confidence + 0.1:
        return secondary

    # For strings, prefer longer (more detail) unless confidence strongly differs
    if isinstance(primary, str) and isinstance(secondary, str):
        if len(secondary) > len(primary) * 1.5 and secondary_confidence >= primary_confidence:
            return secondary

    return primary


def _pick_best_dict(
    primary: dict[str, Any],
    secondary: dict[str, Any],
    primary_confidence: float,
    secondary_confidence: float,
) -> dict[str, Any]:
    """Merge two dicts field-by-field using confidence weighting."""
    all_keys = set(primary.keys()) | set(secondary.keys())
    merged: dict[str, Any] = {}
    for key in all_keys:
        merged[key] = _pick_best(
            primary.get(key),
            secondary.get(key),
            primary_confidence,
            secondary_confidence,
        )
    return merged


def merge_extraction_results(
    primary: ExtractionResult,
    secondary: ExtractionResult,
    primary_confidence: float = 0.7,
    secondary_confidence: float = 0.5,
) -> ExtractionResult:
    """Merge two ExtractionResults with confidence-weighted field selection.

    Args:
        primary: Result from the first (usually primary model) pass.
        secondary: Result from the second (fallback model) pass.
        primary_confidence: Confidence score for primary (0.0–1.0).
        secondary_confidence: Confidence score for secondary (0.0–1.0).

    Returns:
        Merged ExtractionResult with the best fields from each source.
    """
    merged_invoice = _pick_best_dict(
        primary.invoice_info or {},
        secondary.invoice_info or {},
        primary_confidence,
        secondary_confidence,
    )
    merged_vendor = _pick_best_dict(
        primary.vendor_info or {},
        secondary.vendor_info or {},
        primary_confidence,
        secondary_confidence,
    )
    merged_customer = _pick_best_dict(
        primary.customer_info or {},
        secondary.customer_info or {},
        primary_confidence,
        secondary_confidence,
    )

    # For line items: prefer the set with more items, or the higher-confidence one
    p_items = primary.line_items or []
    s_items = secondary.line_items or []
    if not p_items:
        merged_items = s_items
    elif not s_items:
        merged_items = p_items
    elif secondary_confidence > primary_confidence + 0.1 and len(s_items) >= len(p_items):
        merged_items = s_items
    else:
        merged_items = p_items

    # Document type: prefer primary unless secondary is more specific
    doc_type = primary.document_type or secondary.document_type or "invoice"
    is_invoice_conf = max(
        primary.is_invoice_confidence,
        secondary.is_invoice_confidence,
    )

    return ExtractionResult(
        invoice_info=merged_invoice,
        vendor_info=merged_vendor,
        customer_info=merged_customer,
        line_items=merged_items,
        raw_response=primary.raw_response or secondary.raw_response,
        document_type=doc_type,
        is_invoice_confidence=is_invoice_conf,
    )
