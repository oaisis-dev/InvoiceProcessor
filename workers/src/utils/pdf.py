"""PDF rotation detection and correction utilities.

Adapted from backend/File_Handling/autorotate.py — works with bytes
instead of file paths for Cloud Run compatibility.
"""

from __future__ import annotations

import fitz  # PyMuPDF

from src.utils.logging import get_logger

logger = get_logger(__name__)


def page_needs_rotation(page: fitz.Page) -> bool:
    """Analyze text layout to determine if rotation is needed.

    Returns True if majority of text blocks are vertically oriented.
    """
    vertical_blocks = 0
    horizontal_blocks = 0

    for block in page.get_text("dict")["blocks"]:
        if block["type"] != 0:
            continue  # skip images or non-text blocks

        for line in block.get("lines", []):
            for span in line.get("spans", []):
                bbox = span.get("bbox", [])
                if len(bbox) != 4:
                    continue
                x0, y0, x1, y1 = bbox
                width = abs(x1 - x0)
                height = abs(y1 - y0)
                if height > width:
                    vertical_blocks += 1
                else:
                    horizontal_blocks += 1

    return vertical_blocks > horizontal_blocks


def pdf_needs_rotation(pdf_bytes: bytes) -> bool:
    """Returns True if the majority of pages in the PDF need rotation."""
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    try:
        pages_needing_rotation = 0
        total_pages = len(doc)

        for page in doc:
            if page.rect.height > page.rect.width or page_needs_rotation(page):
                pages_needing_rotation += 1

        decision = pages_needing_rotation > total_pages / 2
        logger.info(
            "Rotation check: %d/%d pages need rotation → %s",
            pages_needing_rotation,
            total_pages,
            decision,
        )
        return decision
    finally:
        doc.close()


def auto_rotate(pdf_bytes: bytes) -> tuple[bytes, bool]:
    """Rotate portrait pages to landscape if needed.

    Returns:
        tuple: (possibly_rotated_pdf_bytes, was_rotated)
    """
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    rotated = False

    try:
        for page in doc:
            if page.rect.height > page.rect.width or page_needs_rotation(page):
                page.set_rotation((page.rotation + 90) % 360)
                rotated = True

        if rotated:
            result_bytes = doc.tobytes()
            logger.info("PDF rotated to landscape (%d bytes)", len(result_bytes))
            return result_bytes, True
        else:
            logger.info("PDF already in landscape, no rotation needed")
            return pdf_bytes, False
    finally:
        doc.close()
