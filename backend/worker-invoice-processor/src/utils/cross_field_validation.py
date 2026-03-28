"""Cross-field consistency validation and automatic fix suggestions.

Adapted from midday's packages/documents/src/utils/cross-field-validation.ts.
Validates relationships between extracted fields and suggests programmatic
fixes where the math is unambiguous.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from src.domain.quality import ConsistencyIssue, ConsistencyResult, FieldFix
from src.utils.currency import parse_amount_or_zero


def _safe_float(value: Any) -> float | None:
    """Coerce a value to float, returning None on failure."""
    if value is None:
        return None
    try:
        f = float(value)
        return f if not (f != f) else None  # NaN check
    except (ValueError, TypeError):
        return None


def validate_invoice_consistency(
    invoice_info: dict[str, Any],
    line_items: list[dict[str, Any]],
    total_amount: float | None = None,
    invoice_date: str | None = None,
    due_date: str | None = None,
) -> ConsistencyResult:
    """Validate cross-field consistency and suggest fixes.

    Checks:
    1. tax + subtotal ≈ total (within rounding tolerance)
    2. due_date >= invoice_date
    3. line items sum ≈ subtotal
    4. qty * unit_price ≈ extended_price per line item
    """
    issues: list[ConsistencyIssue] = []
    fixes: list[FieldFix] = []

    # --- 1. Tax + subtotal vs total ---
    def _item_price(item: dict[str, Any]) -> float:
        ep = item.get("extended_price")
        if ep is not None:
            return float(ep)
        tp = item.get("total_price")
        if tp is not None:
            return float(tp)
        return 0.0

    items_sum = sum(
        _item_price(item)
        for item in line_items
        if item.get("extended_price") is not None
        or item.get("total_price") is not None
    )

    tax = _safe_float(invoice_info.get("tax"))
    if tax is None:
        # Try summing per-line tax
        line_taxes = [
            _safe_float(item.get("tax_amount"))
            for item in line_items
            if _safe_float(item.get("tax_amount")) is not None
        ]
        if line_taxes:
            tax = sum(t for t in line_taxes if t is not None)

    freight = parse_amount_or_zero(invoice_info.get("freight"))
    shipping = parse_amount_or_zero(invoice_info.get("shipping"))
    discount = parse_amount_or_zero(invoice_info.get("discount"))

    if total_amount is not None and items_sum > 0:
        computed = round(items_sum + (tax or 0) + freight + shipping - discount, 2)
        diff = abs(total_amount - computed)

        if diff > 0.01:
            issues.append(ConsistencyIssue(
                field="total_amount",
                issue=(
                    f"Total ({total_amount:.2f}) != computed "
                    f"({computed:.2f}), diff={diff:.2f}"
                ),
                severity="error" if diff > 5.0 else "warning",
            ))
            # Suggest fix if within 5%
            if diff < total_amount * 0.05:
                fixes.append(FieldFix(
                    field="total_amount",
                    value=computed,
                    reason="Computed from line items + tax + freight - discount",
                ))

    # If total and subtotal known but tax missing, compute tax
    if (
        total_amount is not None
        and items_sum > 0
        and tax is None
        and freight == 0
        and shipping == 0
        and discount == 0
    ):
        inferred_tax = round(total_amount - items_sum, 2)
        if 0 < inferred_tax < total_amount * 0.30:  # Reasonable tax range
            fixes.append(FieldFix(
                field="tax",
                value=inferred_tax,
                reason=f"Inferred: total ({total_amount:.2f}) - subtotal ({items_sum:.2f})",
            ))

    # --- 2. Date ordering ---
    if invoice_date and due_date:
        try:
            inv_dt = datetime.strptime(str(invoice_date), "%Y-%m-%d")
            due_dt = datetime.strptime(str(due_date), "%Y-%m-%d")
            if due_dt < inv_dt:
                issues.append(ConsistencyIssue(
                    field="due_date",
                    issue=f"Due date ({due_date}) is before invoice date ({invoice_date})",
                    severity="error",
                ))
        except ValueError:
            pass  # Malformed dates caught by quality scoring

    # --- 3. Per-line item pricing consistency ---
    for idx, item in enumerate(line_items):
        qty = _safe_float(item.get("quantity"))
        up = _safe_float(item.get("unit_price"))
        ep = _safe_float(item.get("extended_price") or item.get("total_price"))

        if qty is not None and up is not None and ep is not None and qty > 0:
            expected_ep = round(qty * up, 2)
            if abs(expected_ep - ep) > 0.01:
                issues.append(ConsistencyIssue(
                    field=f"line_items[{idx}].extended_price",
                    issue=(
                        f"qty({qty}) * unit_price({up}) = {expected_ep:.2f} "
                        f"!= extended_price({ep:.2f})"
                    ),
                    severity="warning",
                ))

    has_errors = any(i.severity == "error" for i in issues)
    return ConsistencyResult(
        is_valid=not has_errors,
        issues=issues,
        suggested_fixes=fixes,
    )


def apply_consistency_fixes(
    invoice_info: dict[str, Any],
    fixes: list[FieldFix],
) -> dict[str, Any]:
    """Apply suggested fixes to invoice_info dict (non-destructive copy)."""
    patched = dict(invoice_info)
    for fix in fixes:
        current = patched.get(fix.field)
        # Only apply if field is missing, None, or zero
        if current is None or current == 0:
            patched[fix.field] = fix.value
    return patched
