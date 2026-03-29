"""SmartExtractStep: multi-pass quality-driven extraction.

Replaces the old OcrStep + ExtractStep + RepairPricingStep trio with a single
step that uses:
- Unstructured for layout-aware pre-processing (table HTML, region detection)
- Multimodal LLM extraction for text-based PDFs (skip OCR entirely)
- Cascading model fallback (Gemini Flash → Gemini Pro)
- Quality scoring after each pass; additional passes only when needed
- Cross-field consistency validation with mathematical fixes
"""

from __future__ import annotations

from typing import Any

from shared.models import InvoiceRecord
from shared.repositories.invoice_repo import InvoiceRepository
from shared.repositories.line_item_repo import LineItemRepository

from src.domain.quality import QualityScore
from src.pipeline.steps.extract import (
    _normalise_line_item,
    _normalize_date,
)
from src.ports.document_parser import DocumentParser
from src.ports.llm import ExtractionResult, MultiModelExtractor
from src.ports.storage import FileStorage
from src.utils.cross_field_validation import (
    apply_consistency_fixes,
    validate_invoice_consistency,
)
from src.utils.currency import parse_currency
from src.utils.logging import get_logger
from src.utils.quality import (
    calculate_quality_score,
    get_fields_needing_reextraction,
    is_quality_poor,
)
from src.utils.result_merging import merge_extraction_results

logger = get_logger(__name__)


class SmartExtractStep:
    """Multi-pass quality-driven extraction step.

    Absorbs the responsibilities of OcrStep + ExtractStep + RepairPricingStep.
    """

    stage_name = "smart_extraction"
    progress_weight = 53  # OCR (28) + Extract (20) + Repair (5)

    def __init__(
        self,
        extractor: MultiModelExtractor,
        document_parser: DocumentParser,
        storage: FileStorage,
        invoice_repo: InvoiceRepository,
        line_item_repo: LineItemRepository,
        quality_threshold: int = 70,
    ) -> None:
        self._extractor = extractor
        self._parser = document_parser
        self._storage = storage
        self._invoice_repo = invoice_repo
        self._line_item_repo = line_item_repo
        self._quality_threshold = quality_threshold

    async def should_run(self, invoice: InvoiceRecord) -> bool:
        return "Invoice Information" not in invoice.metadata

    async def execute(self, invoice: InvoiceRecord) -> InvoiceRecord:
        # 1. Get PDF bytes
        pdf_bytes = invoice.pdf_bytes or await self._storage.download(invoice.stored_path)

        # 2. Pre-process with unstructured (layout + table detection)
        parsed = await self._parser.parse(pdf_bytes)

        # Store OCR-equivalent results for backward compatibility
        if parsed.raw_text:
            self._invoice_repo.store_raw_text(
                invoice.id, parsed.raw_text, parsed.confidence,
            )
            invoice.raw_text = parsed.raw_text
            invoice.page_texts = parsed.page_texts
            invoice.page_confidences = parsed.page_confidences
            invoice.confidence_scores = {
                "ocr": parsed.confidence,
                "page_confidences": parsed.page_confidences,
            }

        # 3. Pass 1: Primary extraction
        result = await self._pass1_extract(
            pdf_bytes, parsed.raw_text, parsed.page_texts,
            parsed.table_html, parsed.is_text_based,
        )

        # 4. Quality check
        quality = self._score_result(result)
        logger.info(
            "Pass 1 quality for invoice %s: score=%d, missing=%s",
            invoice.id, quality.score, quality.missing_critical_fields,
        )

        # 5. Pass 2: Re-extract with fallback model if quality is poor
        if is_quality_poor(quality, self._quality_threshold):
            try:
                fallback_result = await self._extractor.extract_with_fallback(
                    parsed.raw_text,
                    page_texts=parsed.page_texts or None,
                    pdf_bytes=pdf_bytes if parsed.is_text_based else None,
                    table_html=parsed.table_html or None,
                )
                # Merge with confidence weighting
                p_conf = quality.score / 100.0
                f_quality = self._score_result(fallback_result)
                f_conf = f_quality.score / 100.0
                result = merge_extraction_results(result, fallback_result, p_conf, f_conf)
                quality = self._score_result(result)
                logger.info(
                    "Pass 2 quality for invoice %s: score=%d",
                    invoice.id, quality.score,
                )
            except Exception as exc:
                logger.warning("Pass 2 failed for invoice %s: %s", invoice.id, exc)

        # 6. Pass 3: Targeted field re-extraction if still poor
        if is_quality_poor(quality, self._quality_threshold):
            fields_needed = get_fields_needing_reextraction(quality)
            if fields_needed:
                try:
                    field_values = await self._extractor.extract_targeted_fields(
                        parsed.raw_text, fields_needed,
                    )
                    result = self._apply_targeted_fields(result, field_values)
                    quality = self._score_result(result)
                    logger.info(
                        "Pass 3 quality for invoice %s: score=%d, recovered=%s",
                        invoice.id, quality.score, list(field_values.keys()),
                    )
                except Exception as exc:
                    logger.warning("Pass 3 failed for invoice %s: %s", invoice.id, exc)

        # 7. Pass 4: Cross-field consistency fixes (mathematical, no LLM)
        consistency = validate_invoice_consistency(
            result.invoice_info,
            result.line_items,
            total_amount=self._parse_total(result),
            invoice_date=_normalize_date(result.invoice_info.get("date")),
            due_date=_normalize_date(result.invoice_info.get("due_date")),
        )
        # Update has_total_mismatch flag for the frontend
        has_total_mismatch = any(
            i.field == "total_amount" for i in consistency.issues
        )
        self._invoice_repo.update_has_total_mismatch(invoice.id, has_total_mismatch)

        if consistency.suggested_fixes:
            result = ExtractionResult(
                invoice_info=apply_consistency_fixes(
                    result.invoice_info, consistency.suggested_fixes,
                ),
                vendor_info=result.vendor_info,
                customer_info=result.customer_info,
                line_items=result.line_items,
                raw_response=result.raw_response,
                document_type=result.document_type,
                is_invoice_confidence=result.is_invoice_confidence,
            )
            logger.info(
                "Pass 4 applied %d consistency fixes for invoice %s",
                len(consistency.suggested_fixes), invoice.id,
            )

        # 8. Persist results (same schema as old ExtractStep)
        return self._persist_results(invoice, result, parsed.table_html, quality)

    # ------------------------------------------------------------------
    # Internal helpers
    # ------------------------------------------------------------------

    async def _pass1_extract(
        self,
        pdf_bytes: bytes,
        raw_text: str,
        page_texts: list[str],
        table_html: list[str],
        is_text_based: bool,
    ) -> ExtractionResult:
        """Pass 1: primary extraction via cascading models."""
        if is_text_based:
            # Text-based PDF: send directly to LLM (multimodal)
            return await self._extractor.extract_multimodal(
                pdf_bytes,
                page_texts=page_texts or None,
                table_html=table_html or None,
            )
        elif raw_text:
            # Scanned PDF with OCR text: use text-based extraction
            return await self._extractor.extract_from_text(
                raw_text,
                page_texts=page_texts or None,
                table_html=table_html or None,
            )
        else:
            # Scanned PDF with no OCR text: try multimodal (Gemini can
            # read scanned PDFs visually), fall back to error
            logger.warning(
                "No OCR text available, attempting multimodal extraction on scanned PDF"
            )
            return await self._extractor.extract_multimodal(
                pdf_bytes,
                page_texts=None,
                table_html=table_html or None,
            )

    def _score_result(self, result: ExtractionResult) -> QualityScore:
        """Calculate quality score from an ExtractionResult."""
        vendor_name = result.vendor_info.get("name")
        invoice_number = result.invoice_info.get("number")
        invoice_date = result.invoice_info.get("date")
        total_amount = self._parse_total(result)

        return calculate_quality_score(
            invoice_info=result.invoice_info,
            vendor_info=result.vendor_info,
            line_items=result.line_items,
            total_amount=total_amount,
            vendor_name=vendor_name,
            invoice_number=invoice_number,
            invoice_date=invoice_date,
            detected_currency=result.invoice_info.get("currency"),
        )

    @staticmethod
    def _parse_total(result: ExtractionResult) -> float | None:
        """Parse total_amount from extraction result."""
        total_str = result.invoice_info.get("total")
        if total_str is None:
            return None
        parsed = parse_currency(total_str)
        return parsed.amount if parsed is not None else None

    @staticmethod
    def _apply_targeted_fields(
        result: ExtractionResult, field_values: dict[str, Any],
    ) -> ExtractionResult:
        """Apply targeted field re-extraction results into the ExtractionResult."""
        invoice_info = dict(result.invoice_info)
        vendor_info = dict(result.vendor_info)

        for field, value in field_values.items():
            if value is None:
                continue
            if field == "vendor_name":
                vendor_info["name"] = value
            elif field == "invoice_number":
                invoice_info["number"] = value
            elif field == "invoice_date":
                invoice_info["date"] = value
            elif field == "total_amount":
                invoice_info["total"] = value
            else:
                invoice_info[field] = value

        return ExtractionResult(
            invoice_info=invoice_info,
            vendor_info=vendor_info,
            customer_info=result.customer_info,
            line_items=result.line_items,
            raw_response=result.raw_response,
            document_type=result.document_type,
            is_invoice_confidence=result.is_invoice_confidence,
        )

    def _persist_results(
        self,
        invoice: InvoiceRecord,
        result: ExtractionResult,
        table_html: list[str],
        quality: QualityScore,
    ) -> InvoiceRecord:
        """Persist extraction results to DB — same schema as old ExtractStep."""
        # Build raw_extraction for deterministic re-normalization
        raw_extraction: dict[str, Any] = {
            "header": {
                **(result.invoice_info or {}),
                **({"vendor_name": result.vendor_info.get("name")}
                   if result.vendor_info.get("name") else {}),
            },
            "line_items": list(result.line_items) if result.line_items else [],
            "summary": {},
        }
        for key in ("total", "subtotal", "tax", "freight", "shipping", "discount"):
            val = result.invoice_info.get(key)
            if val is not None:
                raw_extraction["summary"][key] = val
        self._invoice_repo.store_raw_extraction(invoice.id, raw_extraction)
        invoice.raw_extraction = raw_extraction

        # Parse header fields
        vendor_name = result.vendor_info.get("name")
        invoice_number = result.invoice_info.get("number")
        invoice_date = _normalize_date(result.invoice_info.get("date"))
        total_amount = self._parse_total(result)
        detected_currency: str | None = result.invoice_info.get("currency")

        # Compute extraction confidence level
        if quality.score >= 80:
            extraction_confidence = "high"
        elif quality.score >= 60:
            extraction_confidence = "medium"
        else:
            extraction_confidence = "low"

        # Build metadata
        metadata: dict[str, Any] = {
            "Invoice Information": result.invoice_info,
            "Vendor Information": result.vendor_info,
            "Customer Information": result.customer_info,
            "document_type": result.document_type,
            "is_invoice_confidence": result.is_invoice_confidence,
            "detected_currency": detected_currency,
            "quality_score": quality.score,
            "extraction_confidence": extraction_confidence,
            "extraction_method": "smart_extract",
        }
        if table_html:
            metadata["table_html_count"] = len(table_html)
        if quality.issues:
            metadata["extraction_warnings"] = quality.issues

        # Persist extraction results
        self._invoice_repo.store_extraction_results(
            invoice_id=invoice.id,
            metadata=metadata,
            vendor_name=vendor_name,
            invoice_number=invoice_number,
            invoice_date=invoice_date,
            total_amount=total_amount,
        )

        # Persist line items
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
                    dropped, invoice.id,
                )
            if items_with_order:
                self._line_item_repo.bulk_upsert(invoice.id, items_with_order)

        # No separate update_metadata needed — extraction_confidence and
        # extraction_warnings are already included in the metadata dict passed
        # to store_extraction_results above.

        # Populate per-field confidence scores
        if invoice.confidence_scores:
            ocr_conf = invoice.confidence_scores.get("ocr")
            if ocr_conf is not None and isinstance(ocr_conf, (int, float)):
                for field_key in ("vendor_name", "invoice_number", "invoice_date", "total_amount"):
                    if field_key not in invoice.confidence_scores:
                        invoice.confidence_scores[field_key] = round(float(ocr_conf), 4)

        # Update in-memory record
        invoice.metadata = metadata
        invoice.vendor_name = vendor_name
        invoice.invoice_number = invoice_number
        invoice.total_amount = total_amount

        logger.info(
            "SmartExtract complete for invoice %s: vendor=%s, %d line items, "
            "quality=%d, confidence=%s",
            invoice.id, vendor_name,
            len(result.line_items),
            quality.score,
            metadata.get("extraction_confidence"),
        )
        return invoice
