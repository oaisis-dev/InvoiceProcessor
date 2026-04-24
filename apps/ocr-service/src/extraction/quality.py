"""Quality scoring + confidence-weighted merging for the dynamic extraction shape.

Operates on `dict[str, Any]` keyed by canonical `field_key`, reaching into
`canonical.details` for the field lookups (no longer the hardcoded
`InvoiceExtraction` model).

Hybrid scoring approach:
- Math/validity penalties (negative amounts, subtotal + tax mismatch,
  tax-rate mismatch) are always applied — these don't depend on org config.
- Completeness penalties are derived from the worker-supplied
  `field_specs`. Any field marked `is_critical=True` and still missing
  after extraction docks the score, so the multi-pass retry system fires
  for completeness gaps even though "critical" is now org-driven rather
  than hardcoded.
"""

from __future__ import annotations

from typing import Any

from src.extraction.models import CanonicalFieldSpec, QualityScore

# Per-missing-critical-field penalty. Calibrated so a single missing
# critical field drops a perfect math score (100) below the default
# `quality_threshold=70` engine retry gate, but two missing critical fields
# still leave headroom to recover via Pass 2 / Pass 3.
_MISSING_CRITICAL_PENALTY = 35


def _as_number(value: Any) -> float | None:
    """Return `value` as float iff it's a real numeric (excludes bool and strings)."""
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    return None


def _details(dyn: dict[str, Any]) -> dict[str, Any]:
    """Pull the `canonical.details` sub-dict out of the dynamic extraction."""
    ce = dyn.get("canonical") if isinstance(dyn, dict) else None
    if not isinstance(ce, dict):
        return {}
    details = ce.get("details")
    return details if isinstance(details, dict) else {}


def _line_items(dyn: dict[str, Any]) -> list[dict[str, Any]]:
    """Pull the `canonical.line_items` list out of the dynamic extraction."""
    ce = dyn.get("canonical") if isinstance(dyn, dict) else None
    if not isinstance(ce, dict):
        return []
    items = ce.get("line_items")
    if not isinstance(items, list):
        return []
    return [li for li in items if isinstance(li, dict)]


def _is_missing(value: Any) -> bool:
    """A field is missing iff it's None or an empty string. Zero is valid."""
    return value is None or value == ""


def score_quality(
    dyn: dict[str, Any],
    passes_used: int = 1,
    field_specs: list[CanonicalFieldSpec] | None = None,
) -> QualityScore:
    """Score the dynamic extraction on a 0-100 scale.

    Math/validity penalties (always applied):
      - Negative amounts:                                    -5 each
      - Math inconsistency
        (subtotal + tax != total, delta > 1¢):              -10
      - Tax rate mismatch
        (rate * subtotal != tax, delta > 50¢):               -5

    Completeness penalty (derived from worker `field_specs`):
      - Each `is_critical=True` field still missing:         -35

    `field_specs` is optional so callers without an org spec list (tests,
    legacy paths) get math-only scoring. The engine always passes the
    request's spec list through.
    """
    score = 100
    issues: list[str] = []
    missing_critical: list[str] = []
    invalid_fields: list[str] = []

    details = _details(dyn)
    items = _line_items(dyn)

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
            issues.append("tax_rate doesn't match tax_amount / subtotal_amount")

    # Hybrid: completeness derived from worker field specs.
    if field_specs:
        for spec in field_specs:
            if not spec.is_critical:
                continue
            value = _lookup_critical(spec, details, items)
            if _is_missing(value):
                score -= _MISSING_CRITICAL_PENALTY
                issues.append(f"missing critical field {spec.field_key}")
                missing_critical.append(spec.field_key)

    return QualityScore(
        score=max(0, score),
        issues=issues,
        missing_critical=missing_critical,
        invalid_fields=invalid_fields,
        passes_used=passes_used,
    )


def _lookup_critical(
    spec: CanonicalFieldSpec,
    details: dict[str, Any],
    line_items: list[dict[str, Any]],
) -> Any:
    """Return the extracted value for a critical field spec.

    Header / summary fields read from `details`. Line-item fields are
    considered missing only when ALL detected line items leave that field
    blank — partial population means at least one row carries the value.
    Returns None when the field is missing across the appropriate scope.
    """
    if spec.section_type in ("header", "summary"):
        return details.get(spec.field_key)
    # line_item — at least one row must populate the field.
    if not line_items:
        return None
    for li in line_items:
        if not _is_missing(li.get(spec.field_key)):
            return li.get(spec.field_key)
    return None


# ---------------------------------------------------------------------------
# Confidence-weighted merge — combine Pass 1 and Pass 2.
# ---------------------------------------------------------------------------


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

    Operates on the two-block shape (`raw` + `canonical`). Keys missing from
    one side are carried over from the other; keys present in both are
    resolved by confidence delta and per-field heuristics.
    """
    c1 = q1.score / 100.0
    c2 = q2.score / 100.0

    merged: dict[str, Any] = {}
    keys = set(r1.keys()) | set(r2.keys())

    for key in keys:
        v1 = r1.get(key)
        v2 = r2.get(key)

        if key == "canonical":
            merged[key] = _merge_canonical(v1, v2, c1, c2)
            continue

        if key == "raw":
            # Raw labels are literal PDF text — prefer the pass that
            # captured more (richer audit trail).
            merged[key] = _merge_raw_block(v1, v2)
            continue

        merged[key] = _pick_by_confidence(v1, v2, c1, c2)

    return merged


def _merge_canonical(
    v1: Any, v2: Any, c1: float, c2: float
) -> dict[str, Any]:
    """Merge the `canonical` block (details + line_items + classifier)."""
    if not isinstance(v1, dict) or not isinstance(v2, dict):
        picked = _pick_by_confidence(v1, v2, c1, c2)
        return picked if isinstance(picked, dict) else {}

    out: dict[str, Any] = {}
    keys = set(v1.keys()) | set(v2.keys())
    for key in keys:
        a, b = v1.get(key), v2.get(key)
        if key == "details":
            out[key] = _merge_details(a, b, c1, c2)
        elif key == "line_items":
            # Prefer whichever pass found MORE line items.
            li1 = a if isinstance(a, list) else []
            li2 = b if isinstance(b, list) else []
            out[key] = li1 if len(li1) >= len(li2) else li2
        else:
            out[key] = _pick_by_confidence(a, b, c1, c2)
    return out


def _merge_raw_block(v1: Any, v2: Any) -> dict[str, Any]:
    """Richness-pick details and line_items independently."""
    d1 = v1 if isinstance(v1, dict) else {}
    d2 = v2 if isinstance(v2, dict) else {}
    raw_details_a = d1.get("details")
    raw_details_b = d2.get("details")
    raw_lines_a = d1.get("line_items")
    raw_lines_b = d2.get("line_items")
    details_a: dict[str, Any] = raw_details_a if isinstance(raw_details_a, dict) else {}
    details_b: dict[str, Any] = raw_details_b if isinstance(raw_details_b, dict) else {}
    lines_a: list[Any] = raw_lines_a if isinstance(raw_lines_a, list) else []
    lines_b: list[Any] = raw_lines_b if isinstance(raw_lines_b, list) else []
    return {
        "details": details_a if len(details_a) >= len(details_b) else details_b,
        "line_items": lines_a if len(lines_a) >= len(lines_b) else lines_b,
    }


def _merge_details(
    a: Any, b: Any, c1: float, c2: float
) -> dict[str, Any]:
    """Field-by-field merge over the `details` dict."""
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
    """Union the two extra_fields dicts; higher-confidence value wins on collision."""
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
    """Default picker for non-dict values — higher confidence wins, primary breaks ties."""
    if v1 is None and v2 is not None:
        return v2
    if v2 is None and v1 is not None:
        return v1
    return v1 if c1 >= c2 else v2


def _field_heuristic(field_key: str, v1: Any, v2: Any) -> Any:
    """Field-specific merge when confidence scores are within 10 points."""
    if field_key in _NAME_FIELDS:
        return v1 if len(str(v1)) >= len(str(v2)) else v2

    if field_key in _EMAIL_FIELDS:
        v1_is_email = "@" in str(v1)
        v2_is_email = "@" in str(v2)
        if v1_is_email and not v2_is_email:
            return v1
        if v2_is_email and not v1_is_email:
            return v2

    if field_key in _AMOUNT_FIELDS:
        return v1

    return v1
