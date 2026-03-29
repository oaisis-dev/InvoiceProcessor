"""Quality scoring for invoice extraction results.

Adapted from midday's packages/documents/src/utils/validation.ts.
Scores an ExtractionResult from 0–100 based on critical field presence,
validity, and cross-field consistency.
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any

from src.domain.quality import QualityScore
from src.utils.currency import parse_amount, parse_amount_or_zero

# Critical fields and their score penalties when missing / invalid.
_CRITICAL_PENALTIES: dict[str, tuple[int, int]] = {
    # field: (missing_penalty, invalid_penalty)
    "total_amount": (30, 15),
    "vendor_name": (20, 10),
    "invoice_number": (10, 5),
    "invoice_date": (15, 5),
}

_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_ISO_CURRENCY_RE = re.compile(r"^[A-Z]{3}$")


def _is_valid_date(value: str | None) -> bool:
    if not value or not _ISO_DATE_RE.match(value):
        return False
    try:
        datetime.strptime(value, "%Y-%m-%d")
        return True
    except ValueError:
        return False


def _is_valid_amount(value: float | None) -> bool:
    if value is None:
        return False
    if not isinstance(value, (int, float)):
        return False
    return 0 <= value <= 1_000_000_000_000


def _is_valid_currency(value: str | None) -> bool:
    return bool(value and _ISO_CURRENCY_RE.match(value))


def calculate_quality_score(
    invoice_info: dict[str, Any],
    vendor_info: dict[str, Any],
    line_items: list[dict[str, Any]],
    total_amount: float | None = None,
    vendor_name: str | None = None,
    invoice_number: str | None = None,
    invoice_date: str | None = None,
    detected_currency: str | None = None,
) -> QualityScore:
    """Score extraction quality from 0–100.

    Accepts the same fields stored by ExtractStep so SmartExtractStep can
    call this after each extraction pass.
    """
    issues: list[str] = []
    missing: list[str] = []
    invalid: list[str] = []
    score = 100

    # --- total_amount ---
    if total_amount is None:
        # Try to parse from invoice_info.total
        raw_total = invoice_info.get("total")
        if raw_total is not None:
            parsed = parse_amount(raw_total)
            if parsed is not None:
                total_amount = parsed
    if total_amount is None:
        missing.append("total_amount")
        score -= _CRITICAL_PENALTIES["total_amount"][0]
    elif not _is_valid_amount(total_amount):
        invalid.append("total_amount")
        score -= _CRITICAL_PENALTIES["total_amount"][1]

    # --- vendor_name ---
    if not vendor_name:
        vendor_name = vendor_info.get("name")
    if not vendor_name or not str(vendor_name).strip():
        missing.append("vendor_name")
        score -= _CRITICAL_PENALTIES["vendor_name"][0]

    # --- invoice_number ---
    if not invoice_number:
        invoice_number = invoice_info.get("number")
    if not invoice_number or not str(invoice_number).strip():
        missing.append("invoice_number")
        score -= _CRITICAL_PENALTIES["invoice_number"][0]

    # --- invoice_date ---
    if not invoice_date:
        invoice_date = invoice_info.get("date")
    if not invoice_date or not str(invoice_date).strip():
        missing.append("invoice_date")
        score -= _CRITICAL_PENALTIES["invoice_date"][0]
    elif not _is_valid_date(str(invoice_date)):
        invalid.append("invoice_date")
        score -= _CRITICAL_PENALTIES["invoice_date"][1]

    # --- currency ---
    if not detected_currency:
        detected_currency = invoice_info.get("currency")
    if detected_currency and not _is_valid_currency(detected_currency):
        invalid.append("currency")
        issues.append(f"Invalid currency code: {detected_currency}")
        score -= 5

    # --- line items ---
    if not line_items:
        issues.append("No line items extracted")
        score -= 10

    # --- cross-check: line item total + tax + freight + shipping - discount vs invoice total ---
    if total_amount is not None and line_items:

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
        if items_sum > 0:
            # Include tax, freight, shipping, discount (same logic as old ValidateStep)
            line_tax = sum(
                float(item.get("tax_amount") or 0)
                for item in line_items
                if item.get("tax_amount") is not None
            )
            has_line_tax = any(item.get("tax_amount") is not None for item in line_items)
            header_tax = parse_amount_or_zero(invoice_info.get("tax"))
            tax = line_tax if has_line_tax else header_tax

            freight = parse_amount_or_zero(invoice_info.get("freight"))
            shipping = parse_amount_or_zero(invoice_info.get("shipping"))
            discount = parse_amount_or_zero(invoice_info.get("discount"))

            computed = round(items_sum + tax + freight + shipping - discount, 2)
            discrepancy = abs(total_amount - computed)
            pct = discrepancy / max(total_amount, 0.01)
            if discrepancy > 5.0 or pct > 0.05:
                issues.append(
                    f"Line items sum ({items_sum:.2f}) + tax/freight/shipping "
                    f"= {computed:.2f} differs from total "
                    f"({total_amount:.2f}) by {discrepancy:.2f}"
                )
                score -= 10
            elif discrepancy > 1.0:
                issues.append(
                    f"Minor total discrepancy: {discrepancy:.2f}"
                )
                score -= 5

    return QualityScore(
        score=max(0, score),
        issues=issues,
        missing_critical_fields=missing,
        invalid_fields=invalid,
    )


def is_quality_poor(quality: QualityScore, threshold: int = 70) -> bool:
    """Check if extraction quality warrants additional passes."""
    return quality.score < threshold or len(quality.missing_critical_fields) > 0


def get_fields_needing_reextraction(quality: QualityScore) -> list[str]:
    """Return deduplicated list of fields that should be re-extracted."""
    return list(dict.fromkeys(
        quality.missing_critical_fields + quality.invalid_fields
    ))
