"""Document parsing via Unstructured — converts raw PDF bytes to structured elements."""

from __future__ import annotations

import logging
import tempfile

from unstructured.partition.pdf import partition_pdf

from src.parsing.models import ParseResult, Table

logger = logging.getLogger(__name__)


# Re-export so existing imports of `ParseResult` / `Table` from this module
# keep working during the parser-layer migration.
__all__ = ["ParseResult", "Table", "UnstructuredParser"]


class UnstructuredParser:
    """Wraps Unstructured's partition_pdf with tiered strategy support."""

    def __init__(self, timeout: float = 120.0) -> None:
        self._timeout = timeout

    def parse(self, pdf_bytes: bytes, strategy: str = "fast") -> ParseResult:
        """Parse PDF bytes into structured elements.

        Args:
            pdf_bytes: Raw PDF file content.
            strategy: Unstructured strategy — "fast", "hi_res", or "ocr_only".
        """
        with tempfile.NamedTemporaryFile(suffix=".pdf", delete=True) as tmp:
            tmp.write(pdf_bytes)
            tmp.flush()

            elements = partition_pdf(
                filename=tmp.name,
                strategy=strategy,
                languages=["eng"],
                infer_table_structure=(strategy == "hi_res"),
            )

        raw_text = "\n".join(el.text for el in elements if hasattr(el, "text") and el.text)

        tables = [
            Table(
                html=el.metadata.text_as_html,
                page=getattr(el.metadata, "page_number", 0),
            )
            for el in elements
            if hasattr(el.metadata, "text_as_html") and el.metadata.text_as_html
        ]

        page_numbers = [
            getattr(el.metadata, "page_number", 0)
            for el in elements
            if hasattr(el.metadata, "page_number")
        ]
        page_count = max(page_numbers) if page_numbers else 0

        element_dicts = [
            {
                "type": type(el).__name__,
                "text": el.text if hasattr(el, "text") else "",
                "page": getattr(el.metadata, "page_number", 0),
            }
            for el in elements
        ]

        # Per-page text — group every element by its 1-based page number
        # then materialise a list indexed 0..page_count-1. Multimodal
        # routing in the engine reads `is_text_based`; segmentation reads
        # `page_texts` for richer per-page summaries.
        page_texts = _build_page_texts(element_dicts, page_count)
        is_text_based = bool(raw_text.strip())

        logger.info(
            "Parsed %d elements, %d tables, %d pages (strategy=%s, is_text_based=%s)",
            len(elements),
            len(tables),
            page_count,
            strategy,
            is_text_based,
        )

        return ParseResult(
            raw_text=raw_text,
            tables=tables,
            page_count=page_count,
            elements=element_dicts,
            is_text_based=is_text_based,
            page_texts=page_texts,
        )


def _build_page_texts(elements: list[dict], page_count: int) -> list[str]:
    """Concatenate every element's text per page into one string per page."""
    if page_count <= 0:
        return []
    buckets: list[list[str]] = [[] for _ in range(page_count)]
    for el in elements:
        page = el.get("page") or 1
        if not isinstance(page, int) or page < 1 or page > page_count:
            continue
        text = el.get("text") or ""
        if text:
            buckets[page - 1].append(text)
    return ["\n".join(bucket) for bucket in buckets]
