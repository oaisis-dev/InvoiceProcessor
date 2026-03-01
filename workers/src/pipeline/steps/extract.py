"""Step 3: LLM extraction of structured invoice data."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from src.domain.exceptions import ExtractionError
from src.domain.models import InvoiceRecord
from src.ports.llm import LlmExtractor
from src.repositories.invoice_repo import InvoiceRepository
from src.repositories.line_item_repo import LineItemRepository
from src.utils.logging import get_logger

logger = get_logger(__name__)

# LLMs may return variant key names; normalise to DB column names.
_FIELD_ALIASES: dict[str, str] = {
    "qty": "quantity",
    "code": "item_code",
    "product_code": "item_code",
    "price": "unit_price",
    "product_name": "description",
    "item_name": "description",
    "item_description": "description",
    "product_description": "description",
}


def _normalise_line_item(raw: dict[str, Any]) -> dict[str, Any]:
    """Remap known LLM aliases and coerce quantity to a number."""
    item: dict[str, Any] = {}
    for key, value in raw.items():
        canonical = _FIELD_ALIASES.get(key, key)
        item[canonical] = value

    # Ensure quantity is numeric (LLMs sometimes return strings like "2" or "2x")
    q = item.get("quantity")
    if q is not None and not isinstance(q, (int, float)):
        try:
            item["quantity"] = float(str(q).replace(",", "").rstrip("xX"))
        except (ValueError, TypeError):
            logger.warning("Could not parse quantity value: %s", q)
            item["quantity"] = None

    # Ensure tax_amount is numeric (LLMs may return "$6.73" or "6.73")
    t = item.get("tax_amount")
    if t is not None and not isinstance(t, (int, float)):
        try:
            item["tax_amount"] = float(str(t).replace(",", "").replace("$", ""))
        except (ValueError, TypeError):
            logger.warning("Could not parse tax_amount value: %s", t)
            item["tax_amount"] = None

    return item

# Common date formats the LLM might return.
# Order matters for ambiguous dates (e.g. "05/02/2025"):
#   - Named-month formats are tried first (unambiguous)
#   - ISO is tried before numeric day/month variants
#   - EU numeric formats come before US so that DD.MM.YYYY (common in
#     German/European invoices) is not misread as month-first.
_DATE_FORMATS = [
    # Named month — unambiguous
    "%d - %b - %Y",   # 05 - Feb - 2025
    "%d-%b-%Y",        # 05-Feb-2025
    "%d %b %Y",        # 05 Feb 2025
    "%b %d, %Y",       # Feb 05, 2025
    "%B %d, %Y",       # February 05, 2025
    # ISO
    "%Y-%m-%d",        # 2025-02-05
    # European numeric (DD first)
    "%d.%m.%Y",        # 05.02.2025  (German / continental EU)
    "%d/%m/%Y",        # 05/02/2025
    "%d-%m-%Y",        # 05-02-2025
    # US numeric (MM first)
    "%m/%d/%Y",        # 02/05/2025
    "%m-%d-%Y",        # 02-05-2025
]


def _normalize_date(raw: str | None) -> str | None:
    """Parse various LLM date formats into YYYY-MM-DD for Postgres.

    Returns *None* (not the raw string) when no format matches, so that an
    unparseable date never violates the DB DATE column constraint.
    """
    if not raw:
        return None
    cleaned = raw.strip()
    for fmt in _DATE_FORMATS:
        try:
            return datetime.strptime(cleaned, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    logger.warning("Could not parse date: %s — returning None", cleaned)
    return None


class ExtractStep:
    stage_name = "extraction"
    progress_weight = 22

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
        return "Invoice Information" not in invoice.metadata

    async def execute(self, invoice: InvoiceRecord) -> InvoiceRecord:
        if not invoice.raw_text:
            raise ExtractionError("No raw text available for extraction")

        result = await self._extractor.extract_invoice_data(
            invoice.raw_text, page_texts=invoice.page_texts or None
        )

        # Build metadata
        metadata: dict[str, Any] = {
            "Invoice Information": result.invoice_info,
            "Vendor Information": result.vendor_info,
            "Customer Information": result.customer_info,
            "document_type": result.document_type,
            "is_invoice_confidence": result.is_invoice_confidence,
        }

        # Extract header fields
        vendor_name = result.vendor_info.get("name")
        invoice_number = result.invoice_info.get("number")
        invoice_date = _normalize_date(result.invoice_info.get("date"))
        total_str = result.invoice_info.get("total")
        total_amount: float | None = None
        if total_str:
            try:
                total_amount = float(str(total_str).replace(",", "").replace("$", ""))
            except ValueError:
                logger.warning("Could not parse total amount: %s", total_str)

        # Persist extraction results
        self._invoice_repo.store_extraction_results(
            invoice_id=invoice.id,
            metadata=metadata,
            vendor_name=vendor_name,
            invoice_number=invoice_number,
            invoice_date=invoice_date,
            total_amount=total_amount,
        )

        # Persist line items (normalise LLM key names first)
        if result.line_items:
            items_with_order: list[dict[str, object]] = []
            dropped = 0
            for raw_item in result.line_items:
                item = _normalise_line_item(raw_item)
                desc = item.get("description")
                if not desc or not str(desc).strip():
                    dropped += 1
                    continue
                item["sort_order"] = len(items_with_order) + 1
                items_with_order.append(item)
            if dropped:
                logger.warning(
                    "Dropped %d line item(s) with blank description for invoice %s",
                    dropped,
                    invoice.id,
                )
            if items_with_order:
                self._line_item_repo.bulk_upsert(invoice.id, items_with_order)

        # Update in-memory record
        invoice.metadata = metadata
        invoice.vendor_name = vendor_name
        invoice.invoice_number = invoice_number
        invoice.total_amount = total_amount

        logger.info(
            "Extraction complete for invoice %s: vendor=%s, %d line items",
            invoice.id,
            vendor_name,
            len(result.line_items),
        )
        return invoice
