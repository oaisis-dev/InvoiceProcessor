"""Step 4b: LLM self-correction for price-row misalignment.

When the validate step detects a price-shift pattern (unpriced items + total
mismatch), this step sends the OCR text and current extracted items back to
the LLM with a targeted repair prompt, asking it to verify and correct each
line item's price against the original text.
"""

from __future__ import annotations

from typing import Any

from src.domain.models import InvoiceRecord
from src.pipeline.steps.extract import _normalise_line_item
from src.pipeline.steps.validate import ValidateStep
from src.ports.llm import LlmExtractor
from src.repositories.invoice_repo import InvoiceRepository
from src.repositories.line_item_repo import LineItemRepository
from src.utils.logging import get_logger

logger = get_logger(__name__)


class RepairPricingStep:
    stage_name = "repair_pricing"
    progress_weight = 5

    def __init__(
        self,
        extractor: LlmExtractor,
        invoice_repo: InvoiceRepository,
        line_item_repo: LineItemRepository,
    ) -> None:
        self._extractor = extractor
        self._invoice_repo = invoice_repo
        self._line_item_repo = line_item_repo

    async def should_run(self, invoice: InvoiceRecord) -> bool:
        if invoice.metadata.get("repair_attempted"):
            return False
        recs = invoice.metadata.get("recommendations", [])
        return any(
            r.get("type") in {"price_shift", "total_mismatch"} for r in recs
        )

    async def execute(self, invoice: InvoiceRecord) -> InvoiceRecord:
        # 1. Load current line items from DB
        line_items = self._line_item_repo.get_by_invoice_id(invoice.id)
        if not line_items:
            logger.warning("No line items found for repair on invoice %s", invoice.id)
            return invoice

        # 2. Format items as dicts for the repair prompt
        current_items: list[dict[str, Any]] = [
            {
                "sort_order": item.sort_order,
                "item_code": item.item_code,
                "description": item.description,
                "quantity": item.quantity,
                "size": item.size,
                "unit": item.unit,
                "unit_price": item.unit_price,
                "extended_price": item.extended_price,
                "tax_amount": item.tax_amount,
            }
            for item in line_items
        ]

        # 3. Call LLM repair
        logger.info(
            "Attempting price repair for invoice %s (%d items)",
            invoice.id,
            len(current_items),
        )
        result = await self._extractor.repair_line_items(
            raw_text=invoice.raw_text or "",
            current_items=current_items,
            invoice_total=invoice.total_amount,
        )

        # 4. Normalise repaired items and assign sort_order
        repaired_items: list[dict[str, object]] = []
        for idx, raw_item in enumerate(result.line_items):
            item = _normalise_line_item(raw_item)
            desc = item.get("description")
            if not desc or not str(desc).strip():
                continue
            item["sort_order"] = idx + 1
            repaired_items.append(item)

        # 5. Persist repaired items
        if repaired_items:
            self._line_item_repo.bulk_upsert(invoice.id, repaired_items)
            logger.info(
                "Persisted %d repaired line items for invoice %s",
                len(repaired_items),
                invoice.id,
            )

        # 6. Re-check total mismatch using repaired items from DB
        updated_items = self._line_item_repo.get_by_invoice_id(invoice.id)
        new_mismatch_recs = ValidateStep._check_total_mismatch(
            invoice, updated_items
        )
        has_mismatch = any(r["type"] == "total_mismatch" for r in new_mismatch_recs)

        # 7. Update recommendations: remove price_shift/total_mismatch, add new ones
        old_recs: list[dict[str, Any]] = invoice.metadata.get("recommendations", [])
        kept_recs = [
            r
            for r in old_recs
            if r.get("type") not in ("price_shift", "total_mismatch")
        ]
        kept_recs.extend(new_mismatch_recs)

        invoice.metadata["recommendations"] = kept_recs
        self._invoice_repo.update_metadata(
            invoice.id, {"recommendations": kept_recs}
        )

        # 8. Update has_total_mismatch flag
        self._invoice_repo.update_has_total_mismatch(invoice.id, has_mismatch)

        # 9. Mark repair as attempted
        invoice.metadata["repair_attempted"] = True
        self._invoice_repo.update_metadata(invoice.id, {"repair_attempted": True})

        logger.info(
            "Repair complete for invoice %s: mismatch_resolved=%s",
            invoice.id,
            not has_mismatch,
        )
        return invoice
