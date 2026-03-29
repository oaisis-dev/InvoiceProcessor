"""Tests for src/preprocessing/text_extraction.py."""

from __future__ import annotations

import fitz
from src.domain.parsed_document import LayoutRegion
from src.preprocessing.text_extraction import (
    classify_layout_regions,
    extract_text_with_layout,
)


def _make_text_pdf(text: str = "Invoice #123\nVendor: Acme Corp") -> bytes:
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 72), text, fontsize=12)
    pdf_bytes = doc.tobytes()
    doc.close()
    return pdf_bytes


class TestExtractTextWithLayout:
    def test_extracts_blocks(self) -> None:
        pdf = _make_text_pdf("Invoice Header\nLine item text here")
        pages = extract_text_with_layout(pdf)
        assert len(pages) == 1
        assert len(pages[0].blocks) >= 1
        assert "Invoice" in pages[0].raw_text

    def test_multipage(self) -> None:
        doc = fitz.open()
        p1 = doc.new_page()
        p1.insert_text((72, 72), "Page 1 content", fontsize=12)
        p2 = doc.new_page()
        p2.insert_text((72, 72), "Page 2 content", fontsize=12)
        pdf_bytes = doc.tobytes()
        doc.close()

        pages = extract_text_with_layout(pdf_bytes)
        assert len(pages) == 2
        assert pages[0].page_number == 1
        assert pages[1].page_number == 2

    def test_empty_pdf(self) -> None:
        doc = fitz.open()
        doc.new_page()
        pdf_bytes = doc.tobytes()
        doc.close()

        pages = extract_text_with_layout(pdf_bytes)
        assert len(pages) == 1
        assert pages[0].blocks == []

    def test_title_detection(self) -> None:
        pdf = _make_text_pdf("INVOICE")
        pages = extract_text_with_layout(pdf)
        if pages[0].blocks:
            # Short uppercase text should be detected as title
            assert pages[0].blocks[0].is_title is True


class TestClassifyLayoutRegions:
    def test_no_tables_classifies_by_title(self) -> None:
        pdf = _make_text_pdf("INVOICE HEADER")
        pages = extract_text_with_layout(pdf)
        elements = classify_layout_regions(pages, {})
        assert len(elements) >= 1
        # Should be HEADER (title) or OTHER (no table context)
        assert all(
            e.region in (LayoutRegion.HEADER, LayoutRegion.OTHER)
            for e in elements
        )

    def test_with_table_bbox_classifies_regions(self) -> None:
        # Create a PDF with text at different y-positions
        doc = fitz.open()
        page = doc.new_page()
        page.insert_text((72, 50), "Header text", fontsize=12)
        page.insert_text((72, 300), "Table area text", fontsize=12)
        page.insert_text((72, 700), "Footer text", fontsize=12)
        pdf_bytes = doc.tobytes()
        doc.close()

        pages = extract_text_with_layout(pdf_bytes)

        # Simulate a table bbox in the middle of the page
        table_bboxes = {1: [(50, 200, 500, 400)]}
        elements = classify_layout_regions(pages, table_bboxes)

        regions = {e.region for e in elements}
        # Should have at least header and footer regions
        assert LayoutRegion.HEADER in regions or LayoutRegion.FOOTER in regions
