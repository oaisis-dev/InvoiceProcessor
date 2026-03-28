"""Document parser adapter using the unstructured library.

Wraps ``unstructured.partition.pdf.partition_pdf`` to provide layout-aware
pre-processing: text extraction, table structure as HTML, and region
classification (header / table / footer).
"""

from __future__ import annotations

import asyncio
import tempfile
from collections import defaultdict

from src.domain.parsed_document import LayoutElement, LayoutRegion, ParsedDocument
from src.utils.logging import get_logger

logger = get_logger(__name__)


class UnstructuredDocumentParser:
    """Parses PDFs via unstructured's ``partition_pdf``.

    Uses ``strategy="auto"`` which tries fast text extraction first and falls
    back to OCR for scanned/image PDFs.  When ``infer_table_structure=True``,
    tables are returned with HTML in ``element.metadata.text_as_html``.
    """

    def __init__(
        self,
        strategy: str = "auto",
        infer_table_structure: bool = True,
        ocr_languages: str | None = "eng",
        hi_res_model_name: str | None = None,
    ) -> None:
        self._strategy = strategy
        self._infer_table_structure = infer_table_structure
        self._ocr_languages = ocr_languages
        self._hi_res_model_name = hi_res_model_name

    async def parse(self, pdf_bytes: bytes) -> ParsedDocument:
        """Parse a PDF and return structured layout elements."""
        return await asyncio.to_thread(self._parse_sync, pdf_bytes)

    def _parse_sync(self, pdf_bytes: bytes) -> ParsedDocument:
        from unstructured.documents.elements import (  # type: ignore[import-untyped]
            Footer,
            Header,
            PageBreak,
            Table,
            Title,
        )
        from unstructured.partition.pdf import partition_pdf  # type: ignore[import-untyped]

        # Write bytes to a temp file (partition_pdf prefers filenames)
        with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as tmp:
            tmp.write(pdf_bytes)
            tmp_path = tmp.name

        try:
            elements = partition_pdf(
                filename=tmp_path,
                strategy=self._strategy,
                infer_table_structure=self._infer_table_structure,
                include_page_breaks=True,
                **({"ocr_languages": self._ocr_languages} if self._ocr_languages else {}),
                **({"hi_res_model_name": self._hi_res_model_name}
                   if self._hi_res_model_name else {}),
            )
        finally:
            import os
            try:
                os.unlink(tmp_path)
            except OSError:
                pass

        # Classify elements into regions and extract text
        layout_elements: list[LayoutElement] = []
        table_htmls: list[str] = []
        page_text_map: dict[int, list[str]] = defaultdict(list)
        all_text_parts: list[str] = []
        max_page = 1

        # Track whether we've seen a table *per page* to classify header vs footer.
        # On multi-page invoices, page 2 may have its own header before the table.
        seen_table_on_page: set[int] = set()

        for el in elements:
            if isinstance(el, PageBreak):
                continue

            page_num = getattr(el.metadata, "page_number", 1) or 1
            max_page = max(max_page, page_num)
            text = str(el) if el else ""
            page_has_table = page_num in seen_table_on_page

            if isinstance(el, Table):
                seen_table_on_page.add(page_num)
                html = getattr(el.metadata, "text_as_html", None)
                layout_elements.append(LayoutElement(
                    region=LayoutRegion.TABLE,
                    text=text,
                    page_number=page_num,
                    html=html,
                ))
                if html:
                    table_htmls.append(html)

            elif isinstance(el, (Header, Title)):
                layout_elements.append(LayoutElement(
                    region=LayoutRegion.HEADER,
                    text=text,
                    page_number=page_num,
                ))

            elif isinstance(el, Footer):
                layout_elements.append(LayoutElement(
                    region=LayoutRegion.FOOTER,
                    text=text,
                    page_number=page_num,
                ))

            elif not page_has_table:
                # Pre-table text on this page → header region
                layout_elements.append(LayoutElement(
                    region=LayoutRegion.HEADER,
                    text=text,
                    page_number=page_num,
                ))

            else:
                # Post-table text on this page → likely totals / payment terms
                layout_elements.append(LayoutElement(
                    region=LayoutRegion.FOOTER,
                    text=text,
                    page_number=page_num,
                ))

            if text.strip():
                page_text_map[page_num].append(text)
                all_text_parts.append(text)

        # Build per-page texts
        page_texts = [
            "\n".join(page_text_map.get(p, []))
            for p in range(1, max_page + 1)
        ]

        # Detect if text-based: if strategy was "auto" and we got results
        # without the hi_res model, the PDF had extractable text.
        # Heuristic: if total extracted text is reasonably long, it's text-based.
        raw_text = "\n".join(all_text_parts)
        is_text_based = len(raw_text.strip()) > 50

        logger.info(
            "Parsed PDF: %d elements, %d tables, %d pages, text_based=%s",
            len(layout_elements),
            len(table_htmls),
            max_page,
            is_text_based,
        )

        return ParsedDocument(
            raw_text=raw_text,
            table_html=table_htmls,
            layout_elements=layout_elements,
            is_text_based=is_text_based,
            page_count=max_page,
            page_texts=page_texts,
        )
