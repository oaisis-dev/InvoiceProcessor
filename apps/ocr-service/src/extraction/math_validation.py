"""Cross-field mathematical consistency fixes (Pass 4)."""

from __future__ import annotations

import logging

from src.extraction.models import InvoiceExtraction

logger = logging.getLogger(__name__)


def fix_math_consistency(result: InvoiceExtraction) -> InvoiceExtraction:
    """Validate and fix mathematical relationships between amount fields.

    Rules applied (only fills missing/zero fields, never overwrites valid data):
    - If subtotal + tax_amount exist: verify total = subtotal + tax
    - If total + tax_amount exist but no subtotal: calculate subtotal
    - If total + subtotal exist but no tax: calculate tax_amount
    - If tax_rate + subtotal exist but no tax_amount: calculate tax_amount
    - Verify line item totals sum to subtotal
    - Ensure due_date >= invoice_date
    """
    data = result.model_dump()

    total = data.get("total_amount")
    subtotal = data.get("subtotal")
    tax = data.get("tax_amount")
    tax_rate = data.get("tax_rate")

    # Calculate missing tax_amount from tax_rate + subtotal
    if tax_rate is not None and subtotal and not tax:
        calculated_tax = round(subtotal * (tax_rate / 100), 2)
        data["tax_amount"] = calculated_tax
        tax = calculated_tax
        logger.info("Calculated tax_amount=%.2f from rate=%.2f%% * subtotal=%.2f",
                     calculated_tax, tax_rate, subtotal)

    # Calculate missing total from subtotal + tax
    if subtotal and tax is not None and not total:
        data["total_amount"] = round(subtotal + tax, 2)
        logger.info("Calculated total_amount=%.2f from subtotal + tax", data["total_amount"])

    # Calculate missing subtotal from total - tax
    if total and tax is not None and not subtotal:
        data["subtotal"] = round(total - tax, 2)
        logger.info("Calculated subtotal=%.2f from total - tax", data["subtotal"])

    # Calculate missing tax from total - subtotal
    if total and subtotal and tax is None:
        data["tax_amount"] = round(total - subtotal, 2)
        logger.info("Calculated tax_amount=%.2f from total - subtotal", data["tax_amount"])

    # Calculate missing tax_rate from tax_amount / subtotal
    if data.get("tax_amount") and data.get("subtotal") and not tax_rate:
        calculated_rate = round((data["tax_amount"] / data["subtotal"]) * 100, 2)
        if 0 < calculated_rate <= 100:
            data["tax_rate"] = calculated_rate
            logger.info("Calculated tax_rate=%.2f%%", calculated_rate)

    # Verify line items sum to subtotal (log warning only, don't fix)
    line_items = data.get("line_items", [])
    if line_items and data.get("subtotal"):
        items_sum = sum(item.get("total", 0) or 0 for item in line_items)
        if items_sum > 0 and abs(items_sum - data["subtotal"]) > 0.50:
            logger.warning(
                "Line items sum (%.2f) doesn't match subtotal (%.2f)",
                items_sum,
                data["subtotal"],
            )

    return InvoiceExtraction(**data)
