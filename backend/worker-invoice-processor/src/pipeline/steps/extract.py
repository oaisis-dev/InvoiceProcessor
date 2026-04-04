"""Step 3: LLM extraction of structured invoice data."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any

from shared.models import InvoiceRecord
from shared.repositories.invoice_repo import InvoiceRepository
from shared.repositories.line_item_repo import LineItemRepository

from src.domain.exceptions import ExtractionError
from src.ports.llm import LlmExtractor
from src.utils.currency import parse_amount, parse_currency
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


# Matches weight-as-unit patterns like "10 #", "2#", "10LB", "5 lb"
_POUND_PATTERN = re.compile(r"^(\d+(?:\.\d+)?)\s*(?:#|LB|lb|Lb)$")

_PRICE_TOLERANCE = 0.01  # $0.01


def _cross_check_pricing(item: dict[str, Any]) -> dict[str, Any]:
    """Cross-check qty * unit_price vs extended_price; fix when unambiguous.

    Rules (applied in order, first match wins):
    1. extended_price missing but qty and unit_price present → compute it.
    2. unit_price missing but qty (> 0) and extended_price present → compute it.
    3. All three present and inconsistent → infer unit_price = ep / qty
       if the result reproduces extended_price within tolerance.
    """
    qty = item.get("quantity")
    up = item.get("unit_price")
    ep = item.get("extended_price")

    have_qty = isinstance(qty, (int, float))
    have_up = isinstance(up, (int, float))
    have_ep = isinstance(ep, (int, float))

    if have_qty and have_up and not have_ep:
        # Rule 1: compute extended_price
        item["extended_price"] = round(qty * up, 2)  # type: ignore[operator]

    elif have_qty and have_ep and not have_up:
        # Rule 2: compute unit_price
        if qty > 0:  # type: ignore[operator]
            item["unit_price"] = round(ep / qty, 4)  # type: ignore[operator]

    elif have_qty and have_up and have_ep:
        # Rule 3: all three present — check consistency
        expected_ep = round(qty * up, 2)  # type: ignore[operator]
        if abs(expected_ep - ep) > _PRICE_TOLERANCE:  # type: ignore[operator]
            if qty > 0:  # type: ignore[operator]
                inferred_up = round(ep / qty, 4)  # type: ignore[operator]
                recomputed_ep = round(qty * inferred_up, 2)  # type: ignore[operator]
                if abs(recomputed_ep - ep) <= _PRICE_TOLERANCE:  # type: ignore[operator]
                    logger.debug(
                        "Fixing unit_price: %.4f -> %.4f (qty=%.3f, ep=%.2f)",
                        up,
                        inferred_up,
                        qty,
                        ep,
                    )
                    item["unit_price"] = inferred_up

    return item


def _normalise_line_item(raw: dict[str, Any]) -> dict[str, Any]:
    """Remap known LLM aliases, coerce types, and cross-check pricing."""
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
        item["tax_amount"] = parse_amount(t)
        if item["tax_amount"] is None:
            logger.warning("Could not parse tax_amount value: %s", t)

    # Coerce unit_price and extended_price to floats
    for price_field in ("unit_price", "extended_price"):
        raw_price = item.get(price_field)
        if raw_price is not None and not isinstance(raw_price, (int, float)):
            item[price_field] = parse_amount(raw_price)

    # Move pound-sign weight values from unit to size
    unit_val = item.get("unit")
    if unit_val and isinstance(unit_val, str):
        m = _POUND_PATTERN.match(unit_val.strip())
        if m:
            if not item.get("size"):
                item["size"] = unit_val.strip()
            item["unit"] = "LB"

    # Cross-check pricing consistency
    item = _cross_check_pricing(item)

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
    progress_weight = 20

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

        # Build and persist raw_extraction for deterministic re-normalization
        raw_extraction: dict[str, Any] = {
            "header": {
                **(result.invoice_info or {}),
                **({"vendor_name": result.vendor_info.get("name")}
                   if result.vendor_info.get("name") else {}),
            },
            "line_items": list(result.line_items) if result.line_items else [],
            "summary": {},
        }
        # Move total/subtotal/tax into summary if present in invoice_info
        for key in ("total", "subtotal", "tax", "freight", "shipping", "discount"):
            val = result.invoice_info.get(key)
            if val is not None:
                raw_extraction["summary"][key] = val
        self._invoice_repo.store_raw_extraction(invoice.id, raw_extraction)
        invoice.raw_extraction = raw_extraction

        # Extract header fields
        vendor_name = result.vendor_info.get("name")
        invoice_number = result.invoice_info.get("number")
        invoice_date = _normalize_date(result.invoice_info.get("date"))
        total_str = result.invoice_info.get("total")
        total_amount: float | None = None
        detected_currency: str | None = result.invoice_info.get("currency")
        detected_symbol: str | None = None
        if total_str:
            parsed = parse_currency(total_str)
            if parsed is not None:
                total_amount = parsed.amount
                detected_symbol = parsed.symbol
                if not detected_currency and parsed.currency:
                    detected_currency = parsed.currency
            else:
                logger.warning("Could not parse total amount: %s", total_str)

        # Build detected normalization settings from LLM output
        detected_settings: dict[str, str] = {}
        if detected_currency:
            detected_settings["currency_code"] = detected_currency
        if detected_symbol:
            detected_settings["currency_symbol"] = detected_symbol
        for key in ("date_input_format", "decimal_separator", "thousands_separator"):
            val = result.invoice_info.get(key)
            if val is not None and val != "":
                detected_settings[key] = val

        # Build metadata
        metadata: dict[str, Any] = {
            "Invoice Information": result.invoice_info,
            "Vendor Information": result.vendor_info,
            "Customer Information": result.customer_info,
            "document_type": result.document_type,
            "is_invoice_confidence": result.is_invoice_confidence,
            "detected_currency": detected_currency,
        }

        # Persist extraction results
        self._invoice_repo.store_extraction_results(
            invoice_id=invoice.id,
            metadata=metadata,
            vendor_name=vendor_name,
            invoice_number=invoice_number,
            invoice_date=invoice_date,
            total_amount=total_amount,
            detected_settings=detected_settings if detected_settings else None,
        )
        invoice.detected_settings = detected_settings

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

            # Cross-validate line item totals against header total
            self._cross_validate_extraction(
                items_with_order, total_amount, invoice, metadata,
            )

        # Check OCR page confidence and add warnings for low-quality pages
        self._check_ocr_page_confidence(invoice, metadata)

        # Populate per-field confidence scores from OCR confidence
        self._populate_field_confidence(invoice)

        # Persist any warnings/confidence added by cross-validation or OCR checks
        meta_updates: dict[str, Any] = {}
        for key in ("extraction_confidence", "extraction_warnings"):
            if key in metadata:
                meta_updates[key] = metadata[key]
        if meta_updates:
            self._invoice_repo.update_metadata(invoice.id, meta_updates)

        # Update in-memory record
        invoice.metadata = metadata
        invoice.vendor_name = vendor_name
        invoice.invoice_number = invoice_number
        invoice.total_amount = total_amount

        logger.info(
            "Extraction complete for invoice %s: vendor=%s, %d line items%s",
            invoice.id,
            vendor_name,
            len(result.line_items),
            f", confidence={metadata['extraction_confidence']}"
            if "extraction_confidence" in metadata else "",
        )
        return invoice

    @staticmethod
    def _cross_validate_extraction(
        items: list[dict[str, object]],
        total_amount: float | None,
        invoice: InvoiceRecord,
        metadata: dict[str, Any],
    ) -> None:
        """Cross-validate line item totals against header total.

        Thresholds:
        - "low":  discrepancy > $5 OR > 5% of total
        - "medium": discrepancy > $1
        - "high": discrepancy <= $1

        Also performs a tax-inclusive cross-check: if line items have per-line
        tax_amount values, compares sum(extended_price + tax_amount) vs total.
        """
        items_sum = sum(
            (
                float(item["extended_price"])  # type: ignore[arg-type]
                for item in items
                if item.get("extended_price") is not None
            ),
            0.0,
        )
        if total_amount is None or items_sum <= 0:
            return

        discrepancy = abs(total_amount - items_sum)
        pct = discrepancy / max(total_amount, 0.01)

        # Tax-inclusive cross-check
        tax_sum = sum(
            (
                float(item["tax_amount"])  # type: ignore[arg-type]
                for item in items
                if item.get("tax_amount") is not None
            ),
            0.0,
        )
        tax_inclusive_sum = items_sum + tax_sum
        tax_inclusive_discrepancy = abs(total_amount - tax_inclusive_sum)

        # Use the better match (tax-inclusive or exclusive)
        if tax_sum > 0 and tax_inclusive_discrepancy < discrepancy:
            effective_discrepancy = tax_inclusive_discrepancy
            effective_pct = effective_discrepancy / max(total_amount, 0.01)
            sum_label = f"${tax_inclusive_sum:,.2f} (items + tax)"
        else:
            effective_discrepancy = discrepancy
            effective_pct = pct
            sum_label = f"${items_sum:,.2f}"

        if effective_discrepancy > 5.0 or effective_pct > 0.05:
            extraction_confidence = "low"
            warning_msg = (
                f"Line items sum ({sum_label}) differs from invoice total "
                f"(${total_amount:,.2f}) by ${effective_discrepancy:,.2f} "
                f"— this value may be inaccurate, please verify against "
                f"the original invoice"
            )
            metadata.setdefault("extraction_warnings", []).append(warning_msg)
            logger.warning("Invoice %s: %s", invoice.id, warning_msg)
        elif effective_discrepancy > 1.0:
            extraction_confidence = "medium"
            warning_msg = (
                f"Line items sum ({sum_label}) differs from invoice total "
                f"(${total_amount:,.2f}) by ${effective_discrepancy:,.2f} "
                f"— please review for accuracy"
            )
            metadata.setdefault("extraction_warnings", []).append(warning_msg)
        else:
            extraction_confidence = "high"

        metadata["extraction_confidence"] = extraction_confidence

    @staticmethod
    def _check_ocr_page_confidence(
        invoice: InvoiceRecord,
        metadata: dict[str, Any],
    ) -> None:
        """Flag pages with low OCR confidence (< 80%)."""
        page_confs = invoice.page_confidences
        if not page_confs:
            return

        low_pages = [
            (i + 1, round(c, 2))
            for i, c in enumerate(page_confs)
            if 0 < c < 0.80
        ]
        if not low_pages:
            return

        pages_str = ", ".join(
            f"page {p} ({int(c * 100)}%)" for p, c in low_pages
        )
        warning_msg = (
            f"Low OCR confidence on {pages_str} — extracted values from "
            f"these pages may be inaccurate, please verify against the "
            f"original invoice"
        )
        metadata.setdefault("extraction_warnings", []).append(warning_msg)
        logger.warning("Invoice %s: %s", invoice.id, warning_msg)

        # Downgrade extraction confidence if not already low
        current = metadata.get("extraction_confidence")
        if current != "low":
            metadata["extraction_confidence"] = "medium"

    @staticmethod
    def _populate_field_confidence(invoice: InvoiceRecord) -> None:
        """Populate per-field confidence scores derived from OCR confidence.

        Uses overall OCR confidence as a proxy for each extracted header field.
        The frontend InvoiceMetadataForm already reads these keys from
        confidence_scores and renders ConfidenceIndicator for them.
        """
        if not invoice.confidence_scores:
            return
        ocr_conf = invoice.confidence_scores.get("ocr")
        if ocr_conf is None or not isinstance(ocr_conf, (int, float)):
            return
        for field_key in ("vendor_name", "invoice_number", "invoice_date", "total_amount"):
            if field_key not in invoice.confidence_scores:
                invoice.confidence_scores[field_key] = round(float(ocr_conf), 4)
