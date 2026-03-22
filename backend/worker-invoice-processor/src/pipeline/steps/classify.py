"""Step 5: Classification of line items.

Account mapping (category -> GL account/sub_account) is handled by NormalizeStep
using org_categories.default_account/default_sub_account.
"""

from __future__ import annotations

from typing import Any

from shared.models import InvoiceRecord
from shared.repositories.line_item_repo import LineItemRepository

from src.ports.llm import LlmClassifier
from src.utils.logging import get_logger

logger = get_logger(__name__)


class ClassifyStep:
    stage_name = "classification"
    progress_weight = 25

    def __init__(
        self,
        classifier: LlmClassifier,
        line_item_repo: LineItemRepository,
    ) -> None:
        self._classifier = classifier
        self._line_item_repo = line_item_repo

    async def should_run(self, invoice: InvoiceRecord) -> bool:
        if invoice.is_non_invoice:
            return False
        return not self._line_item_repo.has_classified_items(invoice.id)

    async def execute(self, invoice: InvoiceRecord) -> InvoiceRecord:
        items = self._line_item_repo.get_by_invoice_id(invoice.id)
        if not items:
            logger.info("No line items to classify for invoice %s", invoice.id)
            return invoice

        # Prepare items for classification
        items_for_llm: list[dict[str, Any]] = [
            {
                "item_code": item.item_code or f"ITEM-{item.sort_order}",
                "description": item.description or "",
            }
            for item in items
        ]

        # Classify
        classification = await self._classifier.classify_items(items_for_llm)

        # Apply classification
        classified_items: list[dict[str, Any]] = []
        for item in items:
            code = item.item_code or f"ITEM-{item.sort_order}"
            category = classification.get(code, "COS-OTHER")

            classified_items.append({
                "sort_order": item.sort_order,
                "quantity": item.quantity,
                "size": item.size,
                "unit": item.unit,
                "description": item.description,
                "item_code": item.item_code,
                "unit_price": item.unit_price,
                "extended_price": item.extended_price,
                "tax_amount": item.tax_amount,
                "category": category,
            })

        # Persist classified items back to DB
        self._line_item_repo.bulk_upsert(invoice.id, classified_items)

        logger.info(
            "Classification complete for invoice %s: %d items classified",
            invoice.id,
            len(classified_items),
        )
        return invoice
