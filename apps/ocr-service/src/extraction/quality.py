"""Quality scoring and confidence-weighted merging (Midday pattern)."""

from __future__ import annotations

from src.extraction.models import InvoiceExtraction, QualityScore

# Fields and their penalty weights for missing values
CRITICAL_FIELDS: dict[str, int] = {
    "total_amount": 30,
    "currency": 25,
    "vendor_name": 20,
}

IMPORTANT_FIELDS: dict[str, int] = {
    "invoice_number": 5,
}

DATE_FIELDS = ["invoice_date", "due_date"]


def score_quality(result: InvoiceExtraction, passes_used: int = 1) -> QualityScore:
    """Score extraction quality on a 0-100 scale.

    Penalties:
    - Missing total_amount: -30
    - Missing currency: -25
    - Missing vendor_name: -20
    - Missing all dates: -15
    - Missing invoice_number: -5
    - Amount inconsistency (tax + subtotal != total): -10
    - Invalid amounts (negative): -5 each
    """
    score = 100
    issues: list[str] = []
    missing_critical: list[str] = []
    invalid_fields: list[str] = []

    def _is_missing(value) -> bool:
        """A field is missing only if it's None or an empty string.
        Zero is a valid value (e.g. $0.00 total)."""
        return value is None or value == ""

    # Critical field checks
    for field_name, penalty in CRITICAL_FIELDS.items():
        value = getattr(result, field_name, None)
        if _is_missing(value):
            score -= penalty
            issues.append(f"missing {field_name}")
            missing_critical.append(field_name)

    # Important field checks
    for field_name, penalty in IMPORTANT_FIELDS.items():
        value = getattr(result, field_name, None)
        if _is_missing(value):
            score -= penalty
            issues.append(f"missing {field_name}")

    # Date check — penalize only if ALL dates are missing
    has_any_date = any(getattr(result, f, None) for f in DATE_FIELDS)
    if not has_any_date:
        score -= 15
        issues.append("missing all dates")

    # Amount validation
    if result.total_amount is not None and result.total_amount < 0:
        score -= 5
        issues.append("negative total_amount")
        invalid_fields.append("total_amount")

    if result.subtotal is not None and result.subtotal < 0:
        score -= 5
        issues.append("negative subtotal")
        invalid_fields.append("subtotal")

    # Cross-field math consistency
    if result.subtotal and result.tax_amount is not None and result.total_amount:
        expected = result.subtotal + result.tax_amount
        if abs(expected - result.total_amount) > 0.01:
            score -= 10
            issues.append(
                f"amount inconsistency: subtotal({result.subtotal}) + "
                f"tax({result.tax_amount}) != total({result.total_amount})"
            )

    # Tax rate vs actual tax
    if (
        result.tax_rate is not None
        and result.subtotal
        and result.tax_amount is not None
        and result.tax_amount > 0
    ):
        expected_tax = result.subtotal * (result.tax_rate / 100)
        if abs(expected_tax - result.tax_amount) > 0.50:
            score -= 5
            issues.append("tax_rate doesn't match tax_amount / subtotal")

    return QualityScore(
        score=max(0, score),
        issues=issues,
        missing_critical=missing_critical,
        invalid_fields=invalid_fields,
        passes_used=passes_used,
    )


def confidence_weighted_merge(
    r1: InvoiceExtraction,
    q1: QualityScore,
    r2: InvoiceExtraction,
    q2: QualityScore,
) -> InvoiceExtraction:
    """Merge two extraction results using confidence-weighted field selection."""
    c1 = q1.score / 100
    c2 = q2.score / 100

    merged: dict = {}
    for field_name in InvoiceExtraction.model_fields:
        if field_name == "line_items":
            # Prefer the result with more line items
            merged[field_name] = (
                r1.line_items if len(r1.line_items) >= len(r2.line_items) else r2.line_items
            )
            continue

        v1 = getattr(r1, field_name)
        v2 = getattr(r2, field_name)

        # Use `is None` (not truthiness) so 0 is preserved as a valid value
        if v1 is not None and v2 is None:
            merged[field_name] = v1
        elif v2 is not None and v1 is None:
            merged[field_name] = v2
        elif v1 is None and v2 is None:
            merged[field_name] = None
        elif abs(c1 - c2) > 0.1:
            # Clear confidence winner
            merged[field_name] = v1 if c1 > c2 else v2
        else:
            # Close confidence — use field-specific heuristics
            merged[field_name] = _field_heuristic(field_name, v1, v2)

    return InvoiceExtraction(**merged)


def _field_heuristic(field_name: str, v1, v2):
    """Field-specific merge heuristics when confidence is similar."""
    # Prefer longer strings for names/addresses (more complete)
    if field_name in ("vendor_name", "vendor_address", "customer_name", "customer_address"):
        return v1 if len(str(v1)) >= len(str(v2)) else v2

    # Prefer emails that look valid
    if field_name in ("vendor_email",):
        if "@" in str(v1) and "@" not in str(v2):
            return v1
        if "@" in str(v2) and "@" not in str(v1):
            return v2

    # For amounts, prefer any present value (including 0) over None
    if field_name in ("total_amount", "subtotal", "tax_amount"):
        if v1 is not None and v2 is None:
            return v1
        if v2 is not None and v1 is None:
            return v2

    # Default: prefer first result (primary model)
    return v1
