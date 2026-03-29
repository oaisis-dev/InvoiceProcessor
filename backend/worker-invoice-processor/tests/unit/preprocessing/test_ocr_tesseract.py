"""Tests for src/preprocessing/ocr_tesseract.py.

Tesseract may not be installed in all test environments, so these tests
mock pytesseract calls where necessary.
"""

from __future__ import annotations

import sys
from types import ModuleType
from unittest.mock import MagicMock

# Ensure pytesseract is available as a mock module if not installed
if "pytesseract" not in sys.modules:
    _mock_pytesseract = ModuleType("pytesseract")
    _mock_pytesseract.image_to_pdf_or_hocr = MagicMock(return_value=b"")  # type: ignore[attr-defined]
    _mock_pytesseract.image_to_string = MagicMock(return_value="")  # type: ignore[attr-defined]
    sys.modules["pytesseract"] = _mock_pytesseract

from src.preprocessing.ocr_tesseract import (
    OcrOutput,
    TesseractOcrProvider,
    _zoom_image,
)


class TestZoomImage:
    def test_zoom_2x(self) -> None:
        from PIL import Image

        img = Image.new("RGB", (100, 100))
        zoomed = _zoom_image(img, 2.0)
        assert zoomed.width == 200
        assert zoomed.height == 200

    def test_zoom_0_returns_original(self) -> None:
        from PIL import Image

        img = Image.new("RGB", (100, 100))
        result = _zoom_image(img, 0)
        assert result.width == 100

    def test_zoom_1_returns_original(self) -> None:
        from PIL import Image

        img = Image.new("RGB", (100, 100))
        result = _zoom_image(img, 1.0)
        assert result.width == 100


def _make_page_image() -> bytes:
    """Create a minimal PNG image for OCR tests."""
    from io import BytesIO

    from PIL import Image

    img = Image.new("RGB", (200, 100), "white")
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _get_pytesseract_mock() -> MagicMock:
    """Get the mock pytesseract module from sys.modules."""
    return sys.modules["pytesseract"]  # type: ignore[return-value]


class TestTesseractOcrProvider:
    def test_extract_text_with_mock(self) -> None:
        """Test OCR pipeline with mocked pytesseract."""
        provider = TesseractOcrProvider(language="eng")
        page_images = [_make_page_image()]

        hocr = b"""<?xml version="1.0" encoding="UTF-8"?>
        <html xmlns="http://www.w3.org/1999/xhtml">
        <body>
        <div class="ocr_page">
        <span class="ocrx_word" title="bbox 10 10 100 30; x_conf 95.0">Invoice</span>
        <span class="ocrx_word" title="bbox 110 10 200 30; x_conf 90.0">#123</span>
        </div>
        </body>
        </html>"""

        mock_tess = _get_pytesseract_mock()
        mock_tess.image_to_pdf_or_hocr = MagicMock(return_value=hocr)

        result = provider.extract_text(page_images)

        assert isinstance(result, OcrOutput)
        assert "Invoice" in result.raw_text
        assert "#123" in result.raw_text
        assert len(result.page_texts) == 1
        assert result.confidence > 0

    def test_extract_text_empty_images(self) -> None:
        provider = TesseractOcrProvider()
        result = provider.extract_text([])
        assert result.raw_text == ""
        assert result.page_texts == []

    def test_extract_text_handles_failure(self) -> None:
        """OCR failure on a page should not crash — returns empty text."""
        provider = TesseractOcrProvider()
        page_images = [_make_page_image()]

        mock_tess = _get_pytesseract_mock()
        mock_tess.image_to_pdf_or_hocr = MagicMock(
            side_effect=RuntimeError("Tesseract not found"),
        )
        mock_tess.image_to_string = MagicMock(
            side_effect=RuntimeError("Tesseract not found"),
        )

        result = provider.extract_text(page_images)

        assert result.raw_text == ""
        assert len(result.page_texts) == 1


class TestHocrParsing:
    def test_parse_hocr_extracts_words(self) -> None:
        provider = TesseractOcrProvider()
        hocr = b"""<?xml version="1.0"?>
        <html xmlns="http://www.w3.org/1999/xhtml">
        <body>
        <span class="ocrx_word" title="bbox 10 10 80 30; x_conf 92.5">Hello</span>
        <span class="ocrx_word" title="bbox 90 10 160 30; x_conf 88.0">World</span>
        </body>
        </html>"""

        words = provider._parse_hocr(hocr)
        assert len(words) == 2
        assert words[0].text == "Hello"
        assert words[0].confidence > 0.9
        assert words[1].text == "World"

    def test_parse_hocr_empty(self) -> None:
        provider = TesseractOcrProvider()
        words = provider._parse_hocr(b"")
        assert words == []

    def test_parse_hocr_invalid_xml(self) -> None:
        provider = TesseractOcrProvider()
        words = provider._parse_hocr(b"not xml at all")
        assert words == []
