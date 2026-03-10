"""Step 4: Data validation of extracted invoice data.

Adapted from backend/Vendor_Processing/preprocessor.py:87-131.
"""

from __future__ import annotations

from typing import Any

from src.domain.models import InvoiceRecord, LineItem
from src.repositories.invoice_repo import InvoiceRepository
from src.repositories.line_item_repo import LineItemRepository
from src.utils.currency import parse_amount_or_zero
from src.utils.logging import get_logger

logger = get_logger(__name__)

# All fields are soft-required: missing values produce warnings (recommendations)
# but never halt the pipeline.  The invoice always flows through so the user can
# review whatever was extracted.
SOFT_REQUIRED_INVOICE_FIELDS = ["number", "date", "total"]
SOFT_REQUIRED_VENDOR_FIELDS = ["name"]


class ValidateStep:
    stage_name = "validation"
    progress_weight = 7

    def __init__(
        self, invoice_repo: InvoiceRepository, line_item_repo: LineItemRepository
    ) -> None:
        self._invoice_repo = invoice_repo
        self._line_item_repo = line_item_repo

    async def should_run(self, invoice: InvoiceRecord) -> bool:
        if invoice.is_non_invoice:
            return False
        return not invoice.metadata.get("validated", False)

    async def execute(self, invoice: InvoiceRecord) -> InvoiceRecord:
        existing_recommendations = invoice.metadata.get("recommendations", [])
        preserved_recommendations = [
            r
            for r in existing_recommendations
            if r.get("type")
            not in {"missing_field", "unpriced_item", "price_shift", "total_mismatch"}
        ]
        warnings: list[str] = []

        invoice_info = invoice.metadata.get("Invoice Information", {})
        vendor_info = invoice.metadata.get("Vendor Information", {})

        # Check invoice header fields
        for field in SOFT_REQUIRED_INVOICE_FIELDS:
            val = invoice_info.get(field)
            if val is None or str(val).strip() == "":
                warnings.append(f"Missing invoice field: {field}")

        # Check vendor fields
        for field in SOFT_REQUIRED_VENDOR_FIELDS:
            val = vendor_info.get(field)
            if val is None or str(val).strip() == "":
                warnings.append(f"Missing vendor field: {field}")

        # Check line items from DB
        line_items = self._line_item_repo.get_by_invoice_id(invoice.id)
        if not line_items:
            warnings.append("No line items extracted")

        # Check for unpriced line items (description present but no prices)
        unpriced = self._find_unpriced_items(line_items)

        # Check total vs line item sum (advisory)
        recommendations = self._check_total_mismatch(invoice, line_items)

        # If unpriced items AND total mismatch → likely a price-row shift
        has_mismatch = any(r["type"] == "total_mismatch" for r in recommendations)
        if unpriced and has_mismatch:
            items_str = ", ".join(
                f"#{item.sort_order} ({item.description})" for item in unpriced
            )
            recommendations.append(
                {
                    "type": "price_shift",
                    "message": (
                        f"Possible price-row misalignment: {len(unpriced)} line "
                        f"item(s) have no prices ({items_str}) and the invoice "
                        f"total does not match. Prices may have shifted between "
                        f"rows during extraction — please verify all line item "
                        f"amounts against the original document."
                    ),
                    "unpriced_sort_orders": [item.sort_order for item in unpriced],
                }
            )
            logger.warning(
                "Possible price-row shift for invoice %s: %d unpriced items + "
                "total mismatch",
                invoice.id,
                len(unpriced),
            )
        elif unpriced:
            for item in unpriced:
                recommendations.append(
                    {
                        "type": "unpriced_item",
                        "message": (
                            f"Line item #{item.sort_order} "
                            f"({item.description}) has no unit_price or "
                            f"extended_price"
                        ),
                        "sort_order": item.sort_order,
                    }
                )

        # Turn all warnings into recommendations
        for w in warnings:
            recommendations.append({"type": "missing_field", "message": w})
            logger.warning("Validation warning for invoice %s: %s", invoice.id, w)

        recommendations = preserved_recommendations + recommendations
        invoice.metadata["recommendations"] = recommendations
        self._invoice_repo.update_metadata(
            invoice.id, {"recommendations": recommendations}
        )

        self._invoice_repo.update_has_total_mismatch(invoice.id, has_mismatch)

        invoice.metadata["validated"] = True
        self._invoice_repo.update_metadata(invoice.id, {"validated": True})
        logger.info("Validation passed for invoice %s", invoice.id)
        return invoice

    @staticmethod
    def _find_unpriced_items(line_items: list[LineItem]) -> list[LineItem]:
        """Return line items that have a description but no prices at all."""
        return [
            item
            for item in line_items
            if item.description
            and item.unit_price is None
            and item.extended_price is None
        ]

    @staticmethod
    def _check_total_mismatch(
        invoice: InvoiceRecord, line_items: list[LineItem]
    ) -> list[dict[str, Any]]:
        """Compare invoice total against line items + tax + freight + shipping - discount.

        Returns a list of recommendation dicts (empty if no mismatch).
        """
        if invoice.total_amount is None:
            return []
        if not line_items:
            return []

        priced_items = [
            item for item in line_items if item.extended_price is not None
        ]
        if not priced_items:
            return []

        expected = round(invoice.total_amount, 2)
        line_total = sum(item.extended_price or 0 for item in priced_items)
        line_tax = sum(item.tax_amount or 0 for item in priced_items)

        header = invoice.metadata.get("Invoice Information", {})
        has_line_tax = any(item.tax_amount is not None for item in priced_items)

        # Tax: prefer per-line totals; fall back to header-level tax
        tax = line_tax if has_line_tax else parse_amount_or_zero(header.get("tax"))

        # Freight, shipping, discount: always from header
        freight = parse_amount_or_zero(header.get("freight"))
        shipping = parse_amount_or_zero(header.get("shipping"))
        discount = parse_amount_or_zero(header.get("discount"))

        computed = round(line_total + tax + freight + shipping - discount, 2)

        if abs(expected - computed) <= 0.01:
            return []

        # Build readable breakdown
        parts: list[str] = [f"Line items: ${round(line_total, 2):,.2f}"]
        if tax:
            parts.append(f"Tax: ${tax:,.2f}")
        if freight:
            parts.append(f"Freight: ${freight:,.2f}")
        if shipping:
            parts.append(f"Shipping: ${shipping:,.2f}")
        if discount:
            parts.append(f"Discount: ${discount:,.2f}")

        breakdown = " + ".join(parts).replace("+ Discount", "- Discount")
        difference = round(expected - computed, 2)

        return [
            {
                "type": "total_mismatch",
                "message": (
                    f"Invoice total is ${expected:,.2f} but computed "
                    f"{breakdown} = ${computed:,.2f} "
                    f"(difference: ${difference:,.2f}). "
                    "This value may be inaccurate — please verify against "
                    "the original invoice."
                ),
                "expected_total": expected,
                "computed_total": computed,
                "difference": difference,
                "flagged_values": {
                    "invoice_total": expected,
                    "computed_line_items_total": computed,
                },
                "verification_required": True,
            }
        ]
