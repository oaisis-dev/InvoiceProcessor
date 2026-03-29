"""Document parser using PyMuPDF + Tesseract (no unstructured dependency).

Replaces ``UnstructuredDocumentParser`` with an implementation that uses
only PyMuPDF (already a project dependency) and optionally Tesseract for
scanned PDFs.

Orchestrates the preprocessing modules:
- ``pdf_utils`` — text detection, PDF→image conversion
- ``text_extraction`` — text blocks with layout classification
- ``table_extraction`` — table detection via PyMuPDF ``find_tables()``
- ``ocr_tesseract`` — Tesseract OCR for scanned/image PDFs
"""

from __future__ import annotations

import asyncio
from collections import defaultdict

import fitz  # PyMuPDF

from src.domain.parsed_document import LayoutElement, LayoutRegion, ParsedDocument
from src.preprocessing.ocr_tesseract import TesseractOcrProvider
from src.preprocessing.pdf_utils import pdf_to_images
from src.preprocessing.table_extraction import extract_tables
from src.preprocessing.text_extraction import (
    classify_layout_regions,
    extract_text_with_layout,
)
from src.utils.logging import get_logger

logger = get_logger(__name__)

# Minimum character count to consider a PDF text-extractable.
_MIN_TEXT_LENGTH = 50


class PyMuPdfDocumentParser:
    """Parses PDFs using PyMuPDF for text/tables and Tesseract for OCR.

    For text-based PDFs:
    - Extracts text via PyMuPDF (fast, no OCR)
    - Detects tables via ``page.find_tables()``
    - Classifies layout regions (header/table/footer)

    For scanned/image PDFs:
    - Converts pages to images via PyMuPDF
    - Runs Tesseract OCR with adaptive scaling
    - Still attempts table detection on the original PDF
    """

    def __init__(
        self,
        ocr_language: str = "eng",
        char_confidence_threshold: float = 0.0,
    ) -> None:
        self._ocr = TesseractOcrProvider(
            language=ocr_language,
            char_confidence_threshold=char_confidence_threshold,
        )

    async def parse(self, pdf_bytes: bytes) -> ParsedDocument:
        """Parse a PDF and return structured layout elements."""
        return await asyncio.to_thread(self._parse_sync, pdf_bytes)

    def _parse_sync(self, pdf_bytes: bytes) -> ParsedDocument:
        # 1. Extract text per page + detect if text-based
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
        try:
            page_count = len(doc)
            page_texts: list[str] = []
            total_chars = 0
            for page in doc:
                text = page.get_text("text")
                page_texts.append(text)
                total_chars += len(text.strip())
            is_text_based = total_chars >= _MIN_TEXT_LENGTH
        finally:
            doc.close()

        # 2. If scanned, run Tesseract OCR (replaces empty page_texts)
        confidence = 0.0
        page_confidences: list[float] = []
        if not is_text_based:
            logger.info("Scanned PDF detected, running Tesseract OCR")
            page_images = pdf_to_images(pdf_bytes, dpi=300)
            ocr_result = self._ocr.extract_text(page_images)
            # Pad OCR page_texts to match page_count if Tesseract returns fewer pages
            ocr_pages = ocr_result.page_texts
            if len(ocr_pages) < page_count:
                ocr_pages.extend([""] * (page_count - len(ocr_pages)))
            page_texts = ocr_pages[:page_count]
            confidence = ocr_result.confidence
            page_confidences = ocr_result.page_confidences

        raw_text = "\n".join(page_texts)

        # 3. Extract tables (separate fitz.open — find_tables needs page objects)
        table_results = extract_tables(pdf_bytes)
        table_htmls = [t.html for t in table_results if t.html]

        # Build table bbox lookup for layout classification
        table_bboxes_by_page: dict[int, list[tuple[float, float, float, float]]] = (
            defaultdict(list)
        )
        for t in table_results:
            table_bboxes_by_page[t.page_number].append(t.bbox)

        # 4. Classify layout regions
        if is_text_based:
            # Uses get_text("dict") for block positions — separate fitz.open
            pages = extract_text_with_layout(pdf_bytes)
            layout_elements = classify_layout_regions(pages, table_bboxes_by_page)
        else:
            layout_elements = self._classify_ocr_text(page_texts)

        logger.info(
            "Parsed PDF: %d pages, %d tables, text_based=%s, "
            "text_len=%d, confidence=%.2f",
            page_count, len(table_htmls), is_text_based,
            len(raw_text), confidence,
        )

        return ParsedDocument(
            raw_text=raw_text,
            table_html=table_htmls,
            layout_elements=layout_elements,
            is_text_based=is_text_based,
            page_count=page_count,
            page_texts=page_texts,
            confidence=confidence,
            page_confidences=page_confidences,
        )

    @staticmethod
    def _classify_ocr_text(page_texts: list[str]) -> list[LayoutElement]:
        """Simple region classification for OCR text (no bbox info available).

        Without bounding boxes from OCR, we use a simple heuristic:
        first page text → HEADER, other pages → OTHER.
        """
        elements: list[LayoutElement] = []
        for page_idx, text in enumerate(page_texts):
            if not text.strip():
                continue
            page_num = page_idx + 1
            region = LayoutRegion.HEADER if page_num == 1 else LayoutRegion.OTHER
            elements.append(LayoutElement(
                region=region,
                text=text,
                page_number=page_num,
            ))
        return elements
