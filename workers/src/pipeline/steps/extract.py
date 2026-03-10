"""Step 3: LLM extraction of structured invoice data."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any

from src.domain.exceptions import ExtractionError
from src.domain.models import InvoiceRecord
from src.ports.llm import LlmExtractor
from src.repositories.invoice_repo import InvoiceRepository
from src.repositories.line_item_repo import LineItemRepository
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
    "qty_confidence": "quantity_confidence",
    "price_confidence": "unit_price_confidence",
}


# Matches weight-as-unit patterns like "10 #", "2#", "10LB", "5 lb"
_POUND_PATTERN = re.compile(r"^(\d+(?:\.\d+)?)\s*(?:#|LB|lb|Lb)$")

_PRICE_TOLERANCE = 0.01  # $0.01
_LOW_CONFIDENCE_THRESHOLD = 0.80
_LINE_ITEM_KEYS = {
    "quantity",
    "size",
    "unit",
    "description",
    "item_code",
    "unit_price",
    "extended_price",
    "tax_amount",
    "category",
    "account",
    "sub_account",
    "extra",
}
_NUMERIC_CONFIDENCE_FIELDS = (
    "quantity_confidence",
    "unit_price_confidence",
    "extended_price_confidence",
    "tax_amount_confidence",
)
_HEADER_NUMERIC_FIELDS = ("subtotal", "tax", "freight", "shipping", "discount", "total")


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


def _is_non_empty(value: Any) -> bool:
    if value is None:
        return False
    if isinstance(value, str):
        return bool(value.strip())
    return True


def _as_confidence(value: Any) -> float | None:
    if value is None:
        return None
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return None
    return max(0.0, min(1.0, parsed))


def _effective_confidence(ocr_confidence: float, llm_confidence: float | None) -> float | None:
    if llm_confidence is None:
        return None
    return min(max(0.0, min(1.0, ocr_confidence)), llm_confidence)


def _sanitise_line_item(item: dict[str, Any]) -> dict[str, Any]:
    """Keep only DB-backed keys before upsert."""
    clean = {k: v for k, v in item.items() if k in _LINE_ITEM_KEYS}
    if "extra" not in clean or not isinstance(clean.get("extra"), dict):
        clean["extra"] = {}
    return clean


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
        ocr_confidence = _as_confidence((invoice.confidence_scores or {}).get("ocr")) or 1.0

        # Extract header fields
        vendor_name = result.vendor_info.get("name")
        invoice_number = result.invoice_info.get("number")
        invoice_date = _normalize_date(result.invoice_info.get("date"))
        total_str = result.invoice_info.get("total")
        total_amount: float | None = None
        detected_currency: str | None = result.invoice_info.get("currency")
        if total_str:
            parsed = parse_currency(total_str)
            if parsed is not None:
                total_amount = parsed.amount
                if not detected_currency and parsed.currency:
                    detected_currency = parsed.currency
            else:
                logger.warning("Could not parse total amount: %s", total_str)

        header_llm_conf = (result.numeric_confidence or {}).get("header", {})
        header_numeric_conf: dict[str, float] = {}
        recommendations: list[dict[str, Any]] = []
        for field in _HEADER_NUMERIC_FIELDS:
            llm_conf = _as_confidence(header_llm_conf.get(field))
            effective = _effective_confidence(ocr_confidence, llm_conf)
            if effective is None:
                continue
            header_numeric_conf[field] = round(effective, 4)
            if effective < _LOW_CONFIDENCE_THRESHOLD:
                recommendations.append(
                    {
                        "type": "low_confidence_value",
                        "field": field,
                        "confidence": round(effective, 4),
                        "threshold": _LOW_CONFIDENCE_THRESHOLD,
                        "message": (
                            f"{field} may be inaccurate (confidence {effective:.0%}) — "
                            "please verify against the original invoice."
                        ),
                    }
                )

        line_item_numeric_conf: list[dict[str, Any]] = []

        # Build metadata
        metadata: dict[str, Any] = {
            "Invoice Information": result.invoice_info,
            "Vendor Information": result.vendor_info,
            "Customer Information": result.customer_info,
            "document_type": result.document_type,
            "is_invoice_confidence": result.is_invoice_confidence,
            "detected_currency": detected_currency,
            "numeric_confidence": {
                "header": header_numeric_conf,
                "line_items": line_item_numeric_conf,
            },
            "recommendations": recommendations,
        }
        if result.extraction_trace:
            metadata["extraction_trace"] = result.extraction_trace

        items_with_order: list[dict[str, object]] = []
        # Persist line items (normalise LLM key names first)
        if result.line_items:
            dropped = 0
            for raw_item in result.line_items:
                item = _normalise_line_item(raw_item)
                desc = item.get("description")
                if not desc or not str(desc).strip():
                    dropped += 1
                    continue
                sort_order = len(items_with_order) + 1
                numeric_conf_entry: dict[str, Any] = {"sort_order": sort_order}
                for conf_field in _NUMERIC_CONFIDENCE_FIELDS:
                    llm_conf = _as_confidence(item.pop(conf_field, None))
                    if llm_conf is None:
                        continue
                    value_field = conf_field.replace("_confidence", "")
                    effective = _effective_confidence(ocr_confidence, llm_conf)
                    if effective is None:
                        continue
                    numeric_conf_entry[value_field] = round(effective, 4)
                    if effective < _LOW_CONFIDENCE_THRESHOLD:
                        recommendations.append(
                            {
                                "type": "low_confidence_value",
                                "field": value_field,
                                "sort_order": sort_order,
                                "confidence": round(effective, 4),
                                "threshold": _LOW_CONFIDENCE_THRESHOLD,
                                "message": (
                                    f"Line item #{sort_order} {value_field} may be inaccurate "
                                    f"(confidence {effective:.0%}) — please verify against the "
                                    "original invoice."
                                ),
                            }
                        )

                if len(numeric_conf_entry) > 1:
                    line_item_numeric_conf.append(numeric_conf_entry)

                clean_item = _sanitise_line_item(item)
                clean_item["sort_order"] = sort_order
                items_with_order.append(clean_item)
            if dropped:
                logger.warning(
                    "Dropped %d line item(s) with blank description for invoice %s",
                    dropped,
                    invoice.id,
                )
            if items_with_order:
                self._line_item_repo.bulk_upsert(invoice.id, items_with_order)

        # Cross-validate line item totals against header total (advisory signal)
        if items_with_order:
            items_sum = sum(
                (
                    float(item["extended_price"])  # type: ignore[arg-type]
                    for item in items_with_order
                    if item.get("extended_price") is not None
                ),
                0.0,
            )
            if total_amount is not None and items_sum > 0:
                discrepancy = abs(total_amount - items_sum)
                if discrepancy > 0.01 and discrepancy / max(total_amount, 0.01) > 0.10:
                    extraction_confidence = "low"
                    warning_msg = (
                        f"Line items sum (${items_sum:,.2f}) differs from invoice total "
                        f"(${total_amount:,.2f}) by ${discrepancy:,.2f} "
                        f"— values may be inaccurate, please verify against original"
                    )
                    metadata.setdefault("extraction_warnings", []).append(warning_msg)
                    logger.warning("Invoice %s: %s", invoice.id, warning_msg)
                elif discrepancy > 0.01:
                    extraction_confidence = "medium"
                else:
                    extraction_confidence = "high"
                metadata["extraction_confidence"] = extraction_confidence
                self._invoice_repo.update_metadata(
                    invoice.id,
                    {
                        "extraction_confidence": extraction_confidence,
                        **(
                            {"extraction_warnings": metadata["extraction_warnings"]}
                            if "extraction_warnings" in metadata
                            else {}
                        ),
                    },
                )

        total_confidence = header_numeric_conf.get("total")
        merged_confidence_scores = dict(invoice.confidence_scores or {})
        if total_confidence is not None:
            merged_confidence_scores["total_amount"] = total_confidence
        confidence_scores = merged_confidence_scores or None

        # Persist extraction results
        self._invoice_repo.store_extraction_results(
            invoice_id=invoice.id,
            metadata=metadata,
            vendor_name=vendor_name,
            invoice_number=invoice_number,
            invoice_date=invoice_date,
            total_amount=total_amount,
            confidence_scores=confidence_scores,
        )

        # Update in-memory record
        invoice.metadata = metadata
        invoice.vendor_name = vendor_name
        invoice.invoice_number = invoice_number
        invoice.total_amount = total_amount
        invoice.confidence_scores = confidence_scores

        logger.info(
            "Extraction complete for invoice %s: vendor=%s, %d line items%s",
            invoice.id,
            vendor_name,
            len(result.line_items),
            f", confidence={metadata['extraction_confidence']}"
            if "extraction_confidence" in metadata else "",
        )
        return invoice
