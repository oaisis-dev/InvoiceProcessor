"""Port for document pre-processing (layout detection, table extraction, OCR routing)."""

from __future__ import annotations

from typing import Protocol

from src.domain.parsed_document import ParsedDocument


class DocumentParser(Protocol):
    """Parses a PDF into structured layout elements with text and table HTML.

    Implementations handle:
    - Text-based vs scanned PDF detection
    - OCR routing (local Tesseract or cloud Vision API)
    - Layout detection (header, table, footer regions)
    - Table structure extraction as HTML
    """

    async def parse(self, pdf_bytes: bytes) -> ParsedDocument: ...
