"""Document parsing via Unstructured — converts raw PDF bytes to structured elements."""

from __future__ import annotations

import logging
import tempfile
from dataclasses import dataclass, field

from unstructured.partition.pdf import partition_pdf

logger = logging.getLogger(__name__)


@dataclass
class Table:
    html: str
    page: int


@dataclass
class ParseResult:
    raw_text: str
    tables: list[Table] = field(default_factory=list)
    page_count: int = 0
    elements: list[dict] = field(default_factory=list)
    # Phase 1 — text-layer availability signal. True when the PDF had a
    # readable text layer during parsing; False for image-only / scanned
    # PDFs. Drives the extraction engine's multimodal-vs-text decision.
    is_text_based: bool = False
    # Phase 1 — per-page text split. Optional but used by the quality
    # scoring (Phase 5) to localize issues. Empty list when unavailable.
    page_texts: list[str] = field(default_factory=list)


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

        logger.info(
            "Parsed %d elements, %d tables, %d pages (strategy=%s)",
            len(elements),
            len(tables),
            page_count,
            strategy,
        )

        return ParseResult(
            raw_text=raw_text,
            tables=tables,
            page_count=page_count,
            elements=element_dicts,
        )
