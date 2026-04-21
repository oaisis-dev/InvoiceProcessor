"""PDF → page image rasterization via PyMuPDF.

Used only by the Tesseract fallback path (Phase 3). The primary extraction
flow doesn't touch this module — Gemini multimodal reads the PDF directly.
"""

from __future__ import annotations

import logging

import fitz  # PyMuPDF

logger = logging.getLogger(__name__)

# 300 dpi is the sweet spot for OCR accuracy vs. memory — matches the old
# worker's rasterization setting. Tesseract on smaller renders drops accuracy
# on small typography; going higher blows up memory for multi-page docs.
_DEFAULT_DPI = 300


def pdf_to_images(pdf_bytes: bytes, dpi: int = _DEFAULT_DPI) -> list[bytes]:
    """Rasterize every page of a PDF to a PNG byte blob.

    Returns a list of per-page PNG bytes. An empty list means the PDF was
    unreadable (corrupt or zero pages). Callers should treat that as a
    non-recoverable failure — there's no text to OCR.
    """
    try:
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    except Exception:
        logger.exception("PyMuPDF failed to open PDF for rasterization")
        return []

    try:
        # fitz.Matrix scales the default 72-dpi render to the target dpi.
        # Matrix(a, d) applies a horizontal scale `a` and vertical scale `d`.
        scale = dpi / 72.0
        matrix = fitz.Matrix(scale, scale)
        images: list[bytes] = []
        for page in doc:
            pixmap = page.get_pixmap(matrix=matrix)
            images.append(pixmap.tobytes("png"))
        logger.info(
            "Rasterized PDF to %d page images at %d dpi", len(images), dpi
        )
        return images
    finally:
        doc.close()
