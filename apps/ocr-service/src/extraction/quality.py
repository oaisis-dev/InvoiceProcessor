"""Phase 5 — quality scoring + confidence-weighted merging.

Operates on the dynamic extraction shape the engine produces: `dict[str, Any]`
indexed by canonical `field_key`, reaching into `canonical_extraction.details`
for the field lookups (not the old hardcoded `InvoiceExtraction` model).

Per Shift E of the main configurable-extraction plan: OCR-side quality
scoring only penalises *math* / *validity* issues (math inconsistency,
negative amounts, tax-rate mismatch). *Completeness* penalties (missing
total_amount, vendor_name, dates, etc.) moved to the worker's Normalize
step as user-facing `recommendations[]`. The score here is used for
internal multi-pass retry decisions only.

This module is observability-only in Phase 5. Phases 6-8 add the multi-pass
flow that consumes the score for quality-gated early exit, Pass 2 CoT
retries, Pass 3 field-specific re-extraction, and Pass 4 math fixes.
"""

from __future__ import annotations

from typing import Any

from src.extraction.models import QualityScore


def _as_number(value: Any) -> float | None:
    """Return `value` as float iff it's a real numeric (excludes bool and
    strings). Used for math-consistency + negative-amount checks."""
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    return None


def _details(dyn: dict[str, Any]) -> dict[str, Any]:
    """Pull the `canonical_extraction.details` sub-dict out of the dynamic
    extraction. Returns an empty dict when the structure is malformed so
    callers don't need to guard every access."""
    ce = dyn.get("canonical_extraction") if isinstance(dyn, dict) else None
    if not isinstance(ce, dict):
        return {}
    details = ce.get("details")
    return details if isinstance(details, dict) else {}


def score_quality(dyn: dict[str, Any], passes_used: int = 1) -> QualityScore:
    """Score the dynamic extraction on a 0-100 scale.

    Penalty schedule (math + validity only — completeness moved to worker):
      - Negative amounts:       -5 each
      - Math inconsistency
        (subtotal + tax != total, delta > 1¢):    -10
      - Tax rate mismatch
        (rate * subtotal != tax, delta > 50¢):    -5
    """
    score = 100
    issues: list[str] = []
    missing_critical: list[str] = []
    invalid_fields: list[str] = []

    details = _details(dyn)

    total = _as_number(details.get("total_amount"))
    subtotal = _as_number(details.get("subtotal_amount"))
    tax = _as_number(details.get("tax_amount"))
    tax_rate = _as_number(details.get("tax_rate"))

    # Negative amounts are always wrong — flag the field.
    if total is not None and total < 0:
        score -= 5
        issues.append("negative total_amount")
        invalid_fields.append("total_amount")
    if subtotal is not None and subtotal < 0:
        score -= 5
        issues.append("negative subtotal_amount")
        invalid_fields.append("subtotal_amount")

    # Cross-field math consistency — subtotal + tax should equal total.
    if total is not None and subtotal is not None and tax is not None:
        expected = subtotal + tax
        if abs(expected - total) > 0.01:
            score -= 10
            issues.append(
                f"amount inconsistency: subtotal({subtotal}) + tax({tax}) "
                f"!= total({total})"
            )

    # Tax rate sanity — (rate/100) * subtotal should ≈ tax when both are set.
    if (
        tax_rate is not None
        and subtotal is not None
        and subtotal > 0
        and tax is not None
        and tax > 0
    ):
        expected_tax = subtotal * (tax_rate / 100.0)
        if abs(expected_tax - tax) > 0.50:
            score -= 5
            issues.append(
                "tax_rate doesn't match tax_amount / subtotal_amount"
            )

    return QualityScore(
        score=max(0, score),
        issues=issues,
        missing_critical=missing_critical,
        invalid_fields=invalid_fields,
        passes_used=passes_used,
    )


# ---------------------------------------------------------------------------
# Confidence-weighted merge — used by Phase 6 to combine Pass 1 and Pass 2.
# ---------------------------------------------------------------------------


# Heuristic: when two passes return values of similar confidence for the
# same field, these keys tell us which heuristic to use.
_NAME_FIELDS = (
    "vendor_name",
    "vendor_address",
    "customer_name",
    "customer_address",
)
_EMAIL_FIELDS = ("vendor_email", "customer_email")
_AMOUNT_FIELDS = (
    "total_amount",
    "subtotal_amount",
    "tax_amount",
    "freight_amount",
    "shipping_amount",
    "discount_amount",
)


def confidence_weighted_merge(
    r1: dict[str, Any],
    q1: QualityScore,
    r2: dict[str, Any],
    q2: QualityScore,
) -> dict[str, Any]:
    """Merge two dynamic extraction dicts into one, field-by-field, biased
    toward whichever pass scored higher.

    Operates on the full extraction shape (`canonical_extraction.details` +
    `line_items` + `raw_extraction`). Keys missing from one side are
    carried over from the other; keys present in both are resolved by
    confidence delta and per-field heuristics.

    Called by Phase 6 after Pass 1 + Pass 2 both complete.
    """
    c1 = q1.score / 100.0
    c2 = q2.score / 100.0

    merged: dict[str, Any] = {}

    # Top-level keys we know about: canonical_extraction, line_items,
    # raw_extraction. Merge each with its own strategy.
    keys = set(r1.keys()) | set(r2.keys())

    for key in keys:
        v1 = r1.get(key)
        v2 = r2.get(key)

        if key == "line_items":
            # Prefer whichever pass found MORE line items. A pass that
            # missed rows is strictly worse than one that kept them.
            li1 = v1 if isinstance(v1, list) else []
            li2 = v2 if isinstance(v2, list) else []
            merged[key] = li1 if len(li1) >= len(li2) else li2
            continue

        if key == "canonical_extraction":
            merged[key] = _merge_canonical_extraction(v1, v2, c1, c2)
            continue

        if key == "raw_extraction":
            # Raw labels are literal PDF text — prefer the pass with more
            # captured labels (richer audit trail). No heuristics needed.
            merged[key] = _merge_by_richness(v1, v2)
            continue

        # Anything else (future shape additions) — defer to confidence.
        merged[key] = _pick_by_confidence(v1, v2, c1, c2)

    return merged


def _merge_canonical_extraction(
    v1: Any, v2: Any, c1: float, c2: float
) -> dict[str, Any]:
    """Merge the canonical_extraction sub-object. Non-dict entries fall
    back to confidence picking."""
    if not isinstance(v1, dict) or not isinstance(v2, dict):
        return _pick_by_confidence(v1, v2, c1, c2) or {}

    out: dict[str, Any] = {}
    keys = set(v1.keys()) | set(v2.keys())
    for key in keys:
        a, b = v1.get(key), v2.get(key)
        if key == "details":
            out[key] = _merge_details(a, b, c1, c2)
        else:
            out[key] = _pick_by_confidence(a, b, c1, c2)
    return out


def _merge_details(
    a: Any, b: Any, c1: float, c2: float
) -> dict[str, Any]:
    """Field-by-field merge over the `details` dict. Applies per-field
    heuristics (longer strings for names, valid emails, present amounts).

    `extra_fields` is a sub-dict of unbound PDF labels, not a single scalar —
    treating it as one value would discard whichever pass found fewer labels.
    We union the two dicts, preferring the higher-confidence side on key
    collisions so the audit trail stays complete across passes.
    """
    if not isinstance(a, dict):
        return b if isinstance(b, dict) else {}
    if not isinstance(b, dict):
        return a

    out: dict[str, Any] = {}
    keys = set(a.keys()) | set(b.keys())
    for key in keys:
        v1 = a.get(key)
        v2 = b.get(key)
        if key == "extra_fields":
            out[key] = _merge_extra_fields(v1, v2, c1, c2)
            continue
        if v1 is not None and v2 is None:
            out[key] = v1
        elif v2 is not None and v1 is None:
            out[key] = v2
        elif v1 is None and v2 is None:
            out[key] = None
        elif abs(c1 - c2) > 0.1:
            out[key] = v1 if c1 > c2 else v2
        else:
            out[key] = _field_heuristic(key, v1, v2)
    return out


def _merge_extra_fields(
    v1: Any, v2: Any, c1: float, c2: float
) -> dict[str, Any]:
    """Union the two extra_fields dicts; higher-confidence value wins on key
    collision. Non-dict entries fall through to the richer side."""
    d1 = v1 if isinstance(v1, dict) else {}
    d2 = v2 if isinstance(v2, dict) else {}
    merged: dict[str, Any] = {}
    for key in set(d1.keys()) | set(d2.keys()):
        a = d1.get(key)
        b = d2.get(key)
        if a is not None and b is None:
            merged[key] = a
        elif b is not None and a is None:
            merged[key] = b
        else:
            merged[key] = a if c1 >= c2 else b
    return merged


def _pick_by_confidence(v1: Any, v2: Any, c1: float, c2: float) -> Any:
    """Default picker for non-dict values — take the higher-confidence
    result, break ties toward the primary (Pass 1) pass."""
    if v1 is None and v2 is not None:
        return v2
    if v2 is None and v1 is not None:
        return v1
    return v1 if c1 >= c2 else v2


def _merge_by_richness(v1: Any, v2: Any) -> Any:
    """For raw extraction dicts — more keys = richer audit trail, prefer it."""
    if isinstance(v1, dict) and isinstance(v2, dict):
        return v1 if len(v1) >= len(v2) else v2
    return v1 if v1 is not None else v2


def _field_heuristic(field_key: str, v1: Any, v2: Any) -> Any:
    """Field-specific merge when confidence scores are within 10 points."""
    if field_key in _NAME_FIELDS:
        # Longer text is usually more complete (full address, full company
        # name, etc.). Doesn't always hold — but the alternative is a
        # coin-flip on close confidence scores.
        return v1 if len(str(v1)) >= len(str(v2)) else v2

    if field_key in _EMAIL_FIELDS:
        # Prefer whichever one actually looks like an email.
        v1_is_email = "@" in str(v1)
        v2_is_email = "@" in str(v2)
        if v1_is_email and not v2_is_email:
            return v1
        if v2_is_email and not v1_is_email:
            return v2
        # Both or neither — fall through to default.

    if field_key in _AMOUNT_FIELDS:
        # For amounts we already know both are non-None (handled above)
        # so the heuristic reduces to "prefer primary".
        return v1

    # Default: prefer the primary pass.
    return v1
