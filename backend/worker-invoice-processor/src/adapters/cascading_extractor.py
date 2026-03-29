"""Cascading multi-model extractor with fallback and targeted re-extraction.

Wraps one or more ``GeminiLlmExtractor`` instances (or any adapter matching
the same interface) and provides:
- Primary extraction with automatic fallback on failure / rate-limit
- Heavier fallback model with chain-of-thought prompt for pass 2
- Targeted per-field re-extraction in parallel for pass 3
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from typing import Any

from src.domain.exceptions import ExtractionError
from src.ports.llm import ExtractionResult
from src.utils.logging import get_logger

logger = get_logger(__name__)

# Chain-of-thought wrapper added to the extraction prompt on pass 2.
_COT_PREFIX = """\
Think step by step before extracting. First, identify what kind of document \
this is. Then locate the vendor information, invoice metadata, and line items. \
For each line item, carefully match the description to the correct price on \
the same row. Finally, verify that extended_price = quantity × unit_price.

"""


def _is_rate_limit_error(exc: BaseException) -> bool:
    msg = str(exc).lower()
    return any(
        kw in msg
        for kw in ("rate limit", "rate_limit", "too many requests", "quota", "429",
                    "resource_exhausted")
    )


@dataclass
class _ModelConfig:
    """Configuration for a single model in the cascade chain."""

    extractor: Any  # GeminiLlmExtractor (duck typed)
    name: str  # Human-readable label (e.g. "gemini-flash", "gemini-pro")


class CascadingLlmExtractor:
    """Multi-model extractor with cascading fallback.

    Models are tried in order; on failure or rate-limit, the next model is
    attempted.  The ``fallback`` model is used for pass-2 re-extraction with
    chain-of-thought prompting.
    """

    def __init__(
        self,
        primary: Any,
        fallback: Any,
        primary_name: str = "primary",
        fallback_name: str = "fallback",
    ) -> None:
        self._models = [
            _ModelConfig(extractor=primary, name=primary_name),
            _ModelConfig(extractor=fallback, name=fallback_name),
        ]
        self._fallback = _ModelConfig(extractor=fallback, name=fallback_name)

    # ------------------------------------------------------------------
    # MultiModelExtractor protocol methods
    # ------------------------------------------------------------------

    async def extract_multimodal(
        self,
        pdf_bytes: bytes,
        page_texts: list[str] | None = None,
        table_html: list[str] | None = None,
    ) -> ExtractionResult:
        """Try each model in cascade for multimodal extraction."""
        last_error: BaseException | None = None

        for model in self._models:
            try:
                logger.info("Multimodal extraction with %s", model.name)
                result: ExtractionResult = await model.extractor.extract_invoice_multimodal(
                    pdf_bytes, page_texts=page_texts, table_html=table_html,
                )
                logger.info("Multimodal extraction succeeded with %s", model.name)
                return result
            except Exception as exc:
                last_error = exc
                is_rl = _is_rate_limit_error(exc)
                logger.warning(
                    "%s multimodal extraction failed (rate_limit=%s): %s",
                    model.name, is_rl, exc,
                )

        raise ExtractionError(
            f"All models failed for multimodal extraction: {last_error}"
        )

    async def extract_from_text(
        self,
        raw_text: str,
        page_texts: list[str] | None = None,
        table_html: list[str] | None = None,
    ) -> ExtractionResult:
        """Try each model in cascade for text-based extraction."""
        last_error: BaseException | None = None

        # Build enriched text if table HTML is available
        enriched_text = raw_text
        if table_html:
            tables_context = "\n\n".join(
                f"[Pre-detected table {i + 1}]:\n{html}"
                for i, html in enumerate(table_html)
            )
            enriched_text = (
                raw_text
                + "\n\n--- Pre-detected table structures ---\n"
                + tables_context
            )

        for model in self._models:
            try:
                logger.info("Text extraction with %s", model.name)
                result: ExtractionResult = await model.extractor.extract_invoice_data(
                    enriched_text, page_texts=page_texts,
                )
                logger.info("Text extraction succeeded with %s", model.name)
                return result
            except Exception as exc:
                last_error = exc
                logger.warning(
                    "%s text extraction failed: %s", model.name, exc,
                )

        raise ExtractionError(
            f"All models failed for text extraction: {last_error}"
        )

    async def extract_with_fallback(
        self,
        raw_text: str,
        page_texts: list[str] | None = None,
        pdf_bytes: bytes | None = None,
        table_html: list[str] | None = None,
    ) -> ExtractionResult:
        """Pass 2: use the fallback (heavier) model with chain-of-thought.

        Tries multimodal first if pdf_bytes available, then text fallback.
        """
        model = self._fallback

        # Build enriched text with chain-of-thought prefix
        enriched_text = _COT_PREFIX + raw_text
        if table_html:
            tables_context = "\n\n".join(
                f"[Pre-detected table {i + 1}]:\n{html}"
                for i, html in enumerate(table_html)
            )
            enriched_text = (
                raw_text
                + "\n\n--- Pre-detected table structures ---\n"
                + tables_context
            )

        # Try multimodal with fallback model if PDF bytes available
        if pdf_bytes is not None:
            try:
                logger.info("Pass 2: multimodal extraction with %s + CoT", model.name)
                result: ExtractionResult = await model.extractor.extract_invoice_multimodal(
                    pdf_bytes, page_texts=page_texts, table_html=table_html,
                )
                return result
            except Exception as exc:
                logger.warning(
                    "Pass 2 multimodal failed, trying text: %s", exc,
                )

        # Fallback to text extraction with CoT-enriched prompt
        logger.info("Pass 2: text extraction with %s", model.name)
        text_result: ExtractionResult = await model.extractor.extract_invoice_data(
            enriched_text, page_texts=page_texts,
        )
        return text_result

    async def extract_targeted_fields(
        self,
        raw_text: str,
        fields: list[str],
    ) -> dict[str, Any]:
        """Pass 3: re-extract specific fields in parallel using focused prompts.

        Each field gets its own LLM call with a targeted prompt. Uses the
        fallback model for reliability.
        """
        if not fields:
            return {}

        model = self._fallback

        async def _extract_field(field_name: str) -> tuple[str, Any]:
            prompt = (
                f"Extract ONLY the '{field_name}' from this invoice. "
                f"Return a JSON object with a single key '{field_name}' and its value.\n\n"
            )
            if field_name == "total_amount":
                prompt += "Look for the invoice total, grand total, or amount due.\n\n"
            elif field_name == "vendor_name":
                prompt += "Look for the company name in the header/letterhead.\n\n"
            elif field_name == "invoice_number":
                prompt += "Look for invoice #, invoice number, or document number.\n\n"
            elif field_name == "invoice_date":
                prompt += "Look for the invoice date. Return in YYYY-MM-DD format.\n\n"

            try:
                result = await model.extractor.extract_invoice_data(prompt + raw_text)
                # Extract the specific field from the full extraction result
                value: Any = None
                if field_name == "vendor_name":
                    value = result.vendor_info.get("name")
                elif field_name == "invoice_number":
                    value = result.invoice_info.get("number")
                elif field_name == "invoice_date":
                    value = result.invoice_info.get("date")
                elif field_name == "total_amount":
                    value = result.invoice_info.get("total")
                else:
                    value = result.invoice_info.get(field_name)
                return (field_name, value)
            except Exception as exc:
                logger.warning("Failed to re-extract field %s: %s", field_name, exc)
                return (field_name, None)

        tasks = [_extract_field(f) for f in fields]
        results = await asyncio.gather(*tasks, return_exceptions=True)

        extracted: dict[str, Any] = {}
        for result in results:
            if isinstance(result, BaseException):
                continue
            field_name, value = result
            if value is not None:
                extracted[field_name] = value

        logger.info(
            "Targeted re-extraction: %d/%d fields recovered",
            len(extracted), len(fields),
        )
        return extracted
