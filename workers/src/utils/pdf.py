"""PDF rotation detection and correction utilities.

Adapted from backend/File_Handling/autorotate.py — works with bytes
instead of file paths for Cloud Run compatibility.

Corrects pages that have sideways text (e.g. landscape-scanned documents
that should be portrait). Leaves correctly-oriented pages alone.
"""

from __future__ import annotations

import fitz  # PyMuPDF

from src.utils.logging import get_logger

logger = get_logger(__name__)


def _text_is_sideways(page: fitz.Page) -> bool:
    """Analyze text layout to determine if text appears sideways.

    Returns True if the majority of text spans are taller than wide,
    indicating the text is rotated 90°.
    """
    vertical = 0
    horizontal = 0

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
                    vertical += 1
                else:
                    horizontal += 1

    return vertical > horizontal


def _page_needs_rotation(page: fitz.Page) -> bool:
    """Determine if a single page needs 90° rotation.

    A page needs rotation when:
    - It's landscape (wider than tall) AND text reads sideways, OR
    - It has existing PDF rotation metadata that makes text sideways
    """
    is_landscape = page.rect.width > page.rect.height
    has_rotation = page.rotation != 0

    if has_rotation and _text_is_sideways(page):
        return True

    if is_landscape and _text_is_sideways(page):
        return True

    return False


def auto_rotate(pdf_bytes: bytes) -> tuple[bytes, bool]:
    """Correct pages with sideways text to upright orientation.

    Only rotates pages where text appears sideways (e.g. landscape scans
    of portrait documents). Portrait pages with normal horizontal text
    are left untouched.

    Returns:
        tuple: (possibly_rotated_pdf_bytes, was_rotated)
    """
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    rotated = False

    try:
        for page in doc:
            if _page_needs_rotation(page):
                page.set_rotation((page.rotation + 90) % 360)
                rotated = True
                logger.info(
                    "Rotated page %d (was %s, text sideways)",
                    page.number + 1,
                    "landscape" if page.rect.width > page.rect.height else "portrait",
                )

        if rotated:
            result_bytes = doc.tobytes()
            logger.info("PDF corrected (%d bytes)", len(result_bytes))
            return result_bytes, True
        else:
            logger.info("PDF orientation OK, no rotation needed")
            return pdf_bytes, False
    finally:
        doc.close()
