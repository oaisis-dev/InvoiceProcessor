"""PDF utility functions: text detection and page-to-image conversion.

Adapted from unstructured's partition/pdf.py strategy selection logic.
Uses PyMuPDF (already a project dependency) for all PDF operations.
"""

from __future__ import annotations

import fitz  # PyMuPDF

from src.utils.logging import get_logger

logger = get_logger(__name__)

# Minimum character count to consider a PDF text-extractable.
# Invoices typically have at least vendor name + a few numbers.
_MIN_TEXT_LENGTH = 50


def is_text_extractable(pdf_bytes: bytes) -> bool:
    """Check if a PDF has enough extractable text to skip OCR.

    Adapted from unstructured's auto-strategy detection: attempts text
    extraction via PyMuPDF and checks if any page yields meaningful text.

    Returns True if the total extracted text length exceeds the threshold.
    """
    try:
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
        total_chars = 0
        for page in doc:
            text = page.get_text("text")
            total_chars += len(text.strip())
            if total_chars >= _MIN_TEXT_LENGTH:
                doc.close()
                return True
        doc.close()
        return total_chars >= _MIN_TEXT_LENGTH
    except Exception as exc:
        logger.warning("PDF text extraction check failed: %s", exc)
        return False


def pdf_to_images(
    pdf_bytes: bytes,
    dpi: int = 300,
) -> list[bytes]:
    """Convert each page of a PDF to a PNG image.

    Used as input for Tesseract OCR on scanned/image-based PDFs.
    Returns a list of PNG byte buffers (one per page).

    Uses PyMuPDF's ``page.get_pixmap()`` which is already used in the
    project's ``google_vision_ocr.py`` adapter.
    """
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    images: list[bytes] = []
    try:
        for page in doc:
            pixmap = page.get_pixmap(dpi=dpi)
            images.append(pixmap.tobytes("png"))
    finally:
        doc.close()
    return images


def extract_text_per_page(pdf_bytes: bytes) -> list[str]:
    """Extract text from each page of a PDF using PyMuPDF.

    Returns a list of strings (one per page). For text-based PDFs this
    is fast and accurate. For scanned PDFs the result will be empty/sparse.
    """
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    page_texts: list[str] = []
    try:
        for page in doc:
            page_texts.append(page.get_text("text"))
    finally:
        doc.close()
    return page_texts
