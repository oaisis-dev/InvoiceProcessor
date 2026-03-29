"""Tests for src/preprocessing/pdf_utils.py."""

from __future__ import annotations

import fitz
from src.preprocessing.pdf_utils import (
    extract_text_per_page,
    is_text_extractable,
    pdf_to_images,
)


def _make_text_pdf(
    text: str = "Invoice #INV-001\nVendor: Acme Corp Inc.\nDate: 2025-01-15\nTotal: $500.00",
) -> bytes:
    """Create a minimal PDF with embedded text using PyMuPDF."""
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 72), text, fontsize=12)
    pdf_bytes = doc.tobytes()
    doc.close()
    return pdf_bytes


def _make_empty_pdf() -> bytes:
    """Create a PDF with no text content (simulates a scanned PDF)."""
    doc = fitz.open()
    doc.new_page()
    pdf_bytes = doc.tobytes()
    doc.close()
    return pdf_bytes


class TestIsTextExtractable:
    def test_text_pdf_is_extractable(self) -> None:
        pdf = _make_text_pdf()
        assert is_text_extractable(pdf) is True

    def test_empty_pdf_is_not_extractable(self) -> None:
        pdf = _make_empty_pdf()
        assert is_text_extractable(pdf) is False

    def test_short_text_below_threshold(self) -> None:
        pdf = _make_text_pdf("Hi")
        assert is_text_extractable(pdf) is False

    def test_invalid_bytes_returns_false(self) -> None:
        assert is_text_extractable(b"not a pdf") is False


class TestPdfToImages:
    def test_returns_one_image_per_page(self) -> None:
        pdf = _make_text_pdf()
        images = pdf_to_images(pdf, dpi=72)
        assert len(images) == 1
        # Should be PNG bytes
        assert images[0][:4] == b"\x89PNG"

    def test_multipage_pdf(self) -> None:
        doc = fitz.open()
        doc.new_page()
        doc.new_page()
        pdf_bytes = doc.tobytes()
        doc.close()

        images = pdf_to_images(pdf_bytes, dpi=72)
        assert len(images) == 2


class TestExtractTextPerPage:
    def test_extracts_text(self) -> None:
        pdf = _make_text_pdf("Hello World")
        pages = extract_text_per_page(pdf)
        assert len(pages) == 1
        assert "Hello World" in pages[0]

    def test_empty_pdf_returns_empty_strings(self) -> None:
        pdf = _make_empty_pdf()
        pages = extract_text_per_page(pdf)
        assert len(pages) == 1
        assert pages[0].strip() == ""

    def test_multipage_text(self) -> None:
        doc = fitz.open()
        p1 = doc.new_page()
        p1.insert_text((72, 72), "Page One", fontsize=12)
        p2 = doc.new_page()
        p2.insert_text((72, 72), "Page Two", fontsize=12)
        pdf_bytes = doc.tobytes()
        doc.close()

        pages = extract_text_per_page(pdf_bytes)
        assert len(pages) == 2
        assert "Page One" in pages[0]
        assert "Page Two" in pages[1]
