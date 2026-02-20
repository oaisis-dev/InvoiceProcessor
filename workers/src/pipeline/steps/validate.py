"""Step 4: Data validation of extracted invoice data.

Adapted from backend/Vendor_Processing/preprocessor.py:87-131.
"""

from __future__ import annotations

from typing import Any

from src.domain.exceptions import InvoiceValidationError
from src.domain.models import InvoiceRecord, LineItem
from src.repositories.invoice_repo import InvoiceRepository
from src.repositories.line_item_repo import LineItemRepository
from src.utils.logging import get_logger

logger = get_logger(__name__)

REQUIRED_INVOICE_FIELDS = ["number", "date", "total"]
REQUIRED_VENDOR_FIELDS = ["name"]
REQUIRED_ITEM_FIELDS = ["description", "extended_price"]


class ValidateStep:
    stage_name = "validation"
    progress_weight = 10

    def __init__(
        self, invoice_repo: InvoiceRepository, line_item_repo: LineItemRepository
    ) -> None:
        self._invoice_repo = invoice_repo
        self._line_item_repo = line_item_repo

    async def should_run(self, invoice: InvoiceRecord) -> bool:
        return not invoice.metadata.get("validated", False)

    async def execute(self, invoice: InvoiceRecord) -> InvoiceRecord:
        errors: list[str] = []

        invoice_info = invoice.metadata.get("Invoice Information", {})
        vendor_info = invoice.metadata.get("Vendor Information", {})

        # Validate invoice header fields
        for field in REQUIRED_INVOICE_FIELDS:
            val = invoice_info.get(field)
            if val is None or str(val).strip() == "":
                errors.append(f"Missing invoice field: {field}")

        # Validate vendor fields
        for field in REQUIRED_VENDOR_FIELDS:
            val = vendor_info.get(field)
            if val is None or str(val).strip() == "":
                errors.append(f"Missing vendor field: {field}")

        # Validate line items from DB
        line_items = self._line_item_repo.get_by_invoice_id(invoice.id)
        for idx, item in enumerate(line_items):
            for field in REQUIRED_ITEM_FIELDS:
                val = getattr(item, field, None)
                if val is None or str(val).strip() == "":
                    errors.append(f"Line item {idx + 1}: missing {field}")

        # Check total vs line item sum (advisory, not blocking)
        recommendations = self._check_total_mismatch(invoice, line_items)
        invoice.metadata["recommendations"] = recommendations
        self._invoice_repo.update_metadata(
            invoice.id, {"recommendations": recommendations}
        )

        has_mismatch = any(r["type"] == "total_mismatch" for r in recommendations)
        self._invoice_repo.update_has_total_mismatch(invoice.id, has_mismatch)

        if errors:
            error_msg = "; ".join(errors)
            logger.warning("Validation failed for invoice %s: %s", invoice.id, error_msg)
            raise InvoiceValidationError(error_msg)

        invoice.metadata["validated"] = True
        self._invoice_repo.update_metadata(invoice.id, {"validated": True})
        logger.info("Validation passed for invoice %s", invoice.id)
        return invoice

    @staticmethod
    def _check_total_mismatch(
        invoice: InvoiceRecord, line_items: list[LineItem]
    ) -> list[dict[str, Any]]:
        """Compare invoice total_amount against sum of line item extended_prices.

        Returns a list of recommendation dicts (empty if no mismatch).
        """
        if invoice.total_amount is None:
            return []
        if not line_items:
            return []

        prices = [
            item.extended_price
            for item in line_items
            if item.extended_price is not None
        ]
        if not prices:
            return []

        expected = round(invoice.total_amount, 2)
        computed = round(sum(prices), 2)

        if expected == computed:
            return []

        difference = round(expected - computed, 2)
        return [
            {
                "type": "total_mismatch",
                "message": (
                    f"Invoice total is ${expected:,.2f} but line items "
                    f"sum to ${computed:,.2f} (difference: ${difference:,.2f})"
                ),
                "expected_total": expected,
                "computed_total": computed,
                "difference": difference,
            }
        ]
