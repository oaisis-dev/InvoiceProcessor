"""Phase 1 — PyMuPDF-based PDF parser.

Replaces UnstructuredParser as the primary `fast` strategy. PyMuPDF is a
direct, fast, reliable text + table extractor without Unstructured's
probabilistic "silently returns 0 elements" failure mode on Windows +
image-only text layers.

Returns the same `ParseResult` shape the rest of the service depends on
(`raw_text`, `tables`, `page_count`, `elements`), plus a new
`is_text_based` flag that later phases (multimodal Gemini / Tesseract
fallback) use to pick a code path.

Tesseract fallback for scanned PDFs lives in Phase 3; this phase intentionally
keeps Tesseract out of the loop. When `is_text_based=False`, Phase 2's
multimodal Gemini path handles the PDF directly from bytes — no upstream
OCR needed.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

import fitz  # PyMuPDF

from src.parsing.models import ParseResult, Table

logger = logging.getLogger(__name__)

# Minimum character count across all pages to consider the PDF text-extractable.
# Matches the old worker's _MIN_TEXT_LENGTH — cover sheets with just a logo
# and a few bold words (~20 chars) shouldn't trip the "has text" check.
_MIN_TEXT_LENGTH = 50


class PyMuPdfParser:
    """Parses PDFs via PyMuPDF — text layer + table detection, no OCR.

    Output is a `ParseResult` compatible with the existing downstream engine
    and segmentation modules. `is_text_based` is set on the result so the
    extraction engine can branch to multimodal-only (Phase 2) when the text
    layer is empty.

    Args:
        timeout: currently unused — PyMuPDF is synchronous and fast; the
            argument is kept for interface parity with previous parsers.
    """

    def __init__(self, timeout: float = 120.0) -> None:
        self._timeout = timeout

    def parse(self, pdf_bytes: bytes, strategy: str = "fast") -> ParseResult:
        """Parse PDF bytes into a `ParseResult`.

        `strategy` is accepted for backward-compatibility with callers
        that still pass `hi_res` / `ocr_only` from the retired LlamaParse
        era — it's ignored. PyMuPDF always runs the same local-text-layer
        path; image-only PDFs are handled downstream by the engine's
        multimodal Gemini path.
        """
        del strategy  # reserved for interface parity; see class docstring.
        try:
            doc = fitz.open(stream=pdf_bytes, filetype="pdf")
        except Exception:
            # Corrupt PDF — surface as an empty ParseResult. The engine's
            # zero-text guard (or Phase 2's multimodal path) will handle the
            # empty-content case uniformly.
            logger.exception("PyMuPDF failed to open PDF bytes")
            return ParseResult(raw_text="", tables=[], page_count=0, elements=[])

        try:
            page_texts: list[str] = []
            elements: list[dict[str, Any]] = []
            tables: list[Table] = []

            for page_index, page in enumerate(doc):
                page_number = page_index + 1
                page_text = page.get_text("text") or ""
                page_texts.append(page_text)

                if page_text.strip():
                    elements.append(
                        {
                            "type": "NarrativeText",
                            "text": page_text,
                            "page": page_number,
                        }
                    )

                # Table extraction via PyMuPDF's built-in finder. Some PDFs
                # lack a text layer entirely — find_tables returns an empty
                # tables list in that case rather than raising.
                try:
                    found = page.find_tables()
                    for table in getattr(found, "tables", []):
                        html = _table_to_html(table)
                        if html:
                            tables.append(Table(html=html, page=page_number))
                except Exception:
                    logger.debug(
                        "PyMuPDF find_tables raised on page %d; skipping tables for this page",
                        page_number,
                        exc_info=True,
                    )

            page_count = len(doc)
            raw_text = "\n".join(page_texts)
            total_chars = sum(len(t.strip()) for t in page_texts)
            is_text_based = total_chars >= _MIN_TEXT_LENGTH
        finally:
            doc.close()

        logger.info(
            "PyMuPDF parsed %d pages, %d elements, %d tables, is_text_based=%s, text_len=%d",
            page_count,
            len(elements),
            len(tables),
            is_text_based,
            len(raw_text),
        )

        return ParseResult(
            raw_text=raw_text,
            tables=tables,
            page_count=page_count,
            elements=elements,
            is_text_based=is_text_based,
            page_texts=page_texts,
        )

    async def parse_async(
        self, pdf_bytes: bytes, strategy: str = "fast"
    ) -> ParseResult:
        """Async wrapper — runs the synchronous parse in a worker thread."""
        return await asyncio.to_thread(self.parse, pdf_bytes, strategy)


def _table_to_html(table: Any) -> str:
    """Render a PyMuPDF Table as minimal HTML, compatible with downstream
    code that already handles HTML-formatted table context.

    PyMuPDF's Table object exposes `.extract()` which returns a 2D list.
    We build basic `<table><tr><td>` HTML — downstream prompts get table
    shape, nothing more.
    """
    try:
        rows = table.extract()
    except Exception:
        return ""
    if not rows:
        return ""

    parts = ["<table>"]
    for row in rows:
        parts.append("<tr>")
        for cell in row:
            text = (cell or "").strip() if isinstance(cell, str) else str(cell or "")
            # Minimal escape — the downstream consumer is an LLM prompt, not
            # a browser, so HTML-entity escaping isn't strictly required.
            parts.append(f"<td>{text}</td>")
        parts.append("</tr>")
    parts.append("</table>")
    return "".join(parts)
