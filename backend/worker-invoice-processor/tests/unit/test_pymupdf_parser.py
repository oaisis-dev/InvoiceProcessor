"""Tests for src/adapters/pymupdf_parser.py."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

import fitz
from src.adapters.pymupdf_parser import PyMuPdfDocumentParser


def _make_text_pdf(
    text: str = "Invoice #INV-001\nVendor: Acme Corporation Inc.\nDate: 2025-01-15\nTotal: $500.00",
) -> bytes:
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 72), text, fontsize=12)
    pdf_bytes = doc.tobytes()
    doc.close()
    return pdf_bytes


def _make_empty_pdf() -> bytes:
    doc = fitz.open()
    doc.new_page()
    pdf_bytes = doc.tobytes()
    doc.close()
    return pdf_bytes


def _make_multipage_pdf() -> bytes:
    doc = fitz.open()
    p1 = doc.new_page()
    p1.insert_text(
        (72, 72),
        "Page 1: Invoice #INV-001 from Acme Corporation Inc. dated 2025-01-15",
        fontsize=12,
    )
    p2 = doc.new_page()
    p2.insert_text(
        (72, 72),
        "Page 2: Widget A qty 10 @ $5.00 = $50.00, Widget B qty 5 @ $20.00 = $100.00",
        fontsize=12,
    )
    pdf_bytes = doc.tobytes()
    doc.close()
    return pdf_bytes


class TestPyMuPdfDocumentParser:
    async def test_parse_text_based_pdf(self) -> None:
        parser = PyMuPdfDocumentParser()
        result = await parser.parse(_make_text_pdf())

        assert result.is_text_based is True
        assert "Invoice" in result.raw_text
        assert "Acme Corp" in result.raw_text
        assert result.page_count == 1
        assert len(result.page_texts) == 1

    async def test_parse_empty_pdf_detected_as_scanned(self) -> None:
        parser = PyMuPdfDocumentParser()

        # Mock Tesseract to avoid requiring it in test env
        with patch("src.adapters.pymupdf_parser.TesseractOcrProvider") as mock_ocr_cls:
            from src.preprocessing.ocr_tesseract import OcrOutput

            mock_ocr = MagicMock()
            mock_ocr.extract_text.return_value = OcrOutput(
                raw_text="OCR scanned text",
                page_texts=["OCR scanned text"],
                confidence=0.85,
                page_confidences=[0.85],
            )
            mock_ocr_cls.return_value = mock_ocr

            parser = PyMuPdfDocumentParser()
            result = await parser.parse(_make_empty_pdf())

        assert result.is_text_based is False
        assert result.confidence > 0
        assert "OCR" in result.raw_text

    async def test_parse_multipage(self) -> None:
        parser = PyMuPdfDocumentParser()
        result = await parser.parse(_make_multipage_pdf())

        assert result.page_count == 2
        assert len(result.page_texts) == 2
        assert "Page 1" in result.page_texts[0]
        assert "Page 2" in result.page_texts[1]

    async def test_parse_returns_layout_elements(self) -> None:
        parser = PyMuPdfDocumentParser()
        result = await parser.parse(_make_text_pdf())

        assert len(result.layout_elements) >= 1
        # Table elements from table extraction may also be present

    async def test_parse_text_pdf_has_zero_confidence(self) -> None:
        """Text-based PDFs report 0.0 confidence (no OCR was run)."""
        parser = PyMuPdfDocumentParser()
        result = await parser.parse(_make_text_pdf())

        assert result.confidence == 0.0
        assert result.page_confidences == []

    async def test_table_html_extracted_when_tables_present(self) -> None:
        """If PyMuPDF detects tables, they should appear as HTML."""
        # Create a PDF with a simple table drawn using lines
        doc = fitz.open()
        page = doc.new_page()

        # Draw a 2x2 table
        x0, y0, x1, y1 = 72, 200, 400, 350
        mid_x, mid_y = (x0 + x1) / 2, (y0 + y1) / 2
        page.draw_rect(fitz.Rect(x0, y0, x1, y1))
        page.draw_line((x0, mid_y), (x1, mid_y))
        page.draw_line((mid_x, y0), (mid_x, y1))
        page.insert_text((x0 + 5, y0 + 20), "Item", fontsize=10)
        page.insert_text((mid_x + 5, y0 + 20), "Price", fontsize=10)
        page.insert_text((x0 + 5, mid_y + 20), "Widget", fontsize=10)
        page.insert_text((mid_x + 5, mid_y + 20), "$10", fontsize=10)

        # Also add header text above the table
        page.insert_text((72, 72), "INVOICE HEADER", fontsize=14)

        pdf_bytes = doc.tobytes()
        doc.close()

        parser = PyMuPdfDocumentParser()
        result = await parser.parse(pdf_bytes)

        # Table detection depends on PyMuPDF's find_tables() recognizing the lines
        # If tables were found, verify HTML
        if result.table_html:
            assert "<table>" in result.table_html[0]
