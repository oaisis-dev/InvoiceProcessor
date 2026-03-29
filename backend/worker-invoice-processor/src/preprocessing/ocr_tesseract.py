"""Tesseract OCR for scanned/image-based PDFs.

Adapted from unstructured's ``partition/utils/ocr_models/tesseract_ocr.py``.
Key features preserved:
- HOCR output parsing for word-level bounding boxes
- Character confidence filtering (drops low-confidence chars)
- Adaptive image scaling (zoom for optimal text height)

Simplified for our use case:
- No pandas dependency (uses plain dicts)
- No unstructured_inference dependency
- No cv2 for image scaling (uses PIL resize instead)
- Returns plain text + confidence, not TextRegions

Dependencies: pytesseract (lightweight wrapper), Tesseract binary
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass, field
from io import BytesIO
from typing import Any
from xml.etree import ElementTree

from PIL import Image as PILImage

from src.utils.logging import get_logger

logger = get_logger(__name__)

# Force Tesseract to be single-threaded (unstructured does the same)
if "OMP_THREAD_LIMIT" not in os.environ:
    os.environ["OMP_THREAD_LIMIT"] = "1"

_RE_BBOX = re.compile(r"bbox (\d+) (\d+) (\d+) (\d+)")
_RE_CONF = re.compile(r"x_conf (\d+\.?\d*)")

# Adaptive scaling constants (from unstructured)
_MIN_TEXT_HEIGHT = 12.0
_MAX_TEXT_HEIGHT = 36.0
_OPTIMUM_TEXT_HEIGHT = 20.0
_TEXT_HEIGHT_QUANTILE = 0.75

# Character confidence threshold (0.0 = accept all, 1.0 = reject all)
_DEFAULT_CHAR_CONFIDENCE = 0.0


@dataclass
class OcrWord:
    """A single word detected by OCR with position and confidence."""

    text: str
    left: int
    top: int
    width: int
    height: int
    confidence: float = 0.0


@dataclass
class OcrPageResult:
    """OCR result for a single page."""

    page_number: int
    words: list[OcrWord] = field(default_factory=list)
    raw_text: str = ""
    confidence: float = 0.0


@dataclass
class OcrOutput:
    """Complete OCR output across all pages."""

    raw_text: str = ""
    page_texts: list[str] = field(default_factory=list)
    confidence: float = 0.0
    page_confidences: list[float] = field(default_factory=list)


class TesseractOcrProvider:
    """Tesseract OCR with adaptive scaling and confidence filtering.

    Adapted from unstructured's ``OCRAgentTesseract``.
    """

    def __init__(
        self,
        language: str = "eng",
        char_confidence_threshold: float = _DEFAULT_CHAR_CONFIDENCE,
    ) -> None:
        self._language = language
        self._char_confidence_threshold = char_confidence_threshold

    def extract_text(self, page_images: list[bytes]) -> OcrOutput:
        """Run OCR on a list of page images (PNG bytes).

        Args:
            page_images: List of PNG byte buffers, one per page.

        Returns:
            OcrOutput with raw_text, per-page text, and confidence scores.
        """
        import pytesseract  # type: ignore[import-untyped]

        page_results: list[OcrPageResult] = []

        for page_idx, image_bytes in enumerate(page_images):
            page_num = page_idx + 1
            image = PILImage.open(BytesIO(image_bytes))

            try:
                # First pass: get word data for adaptive scaling
                words = self._extract_words_hocr(image, pytesseract)

                # Adaptive scaling: zoom if text height is outside optimal range
                if words:
                    heights = sorted(w.height for w in words if w.height > 0)
                    if heights:
                        # Use 75th percentile (same as unstructured)
                        idx = int(len(heights) * _TEXT_HEIGHT_QUANTILE)
                        text_height = heights[min(idx, len(heights) - 1)]

                        if text_height < _MIN_TEXT_HEIGHT or text_height > _MAX_TEXT_HEIGHT:
                            zoom = _OPTIMUM_TEXT_HEIGHT / max(text_height, 1)
                            zoom = min(zoom, 4.0)  # Cap zoom to avoid memory issues
                            zoomed = _zoom_image(image, zoom)
                            words = self._extract_words_hocr(zoomed, pytesseract)

                # Build page text from words (sorted by position)
                words.sort(key=lambda w: (w.top, w.left))
                raw_text = self._words_to_text(words)

                # Calculate page confidence
                confidences = [w.confidence for w in words if w.confidence > 0]
                page_conf = sum(confidences) / len(confidences) if confidences else 0.0

                page_results.append(OcrPageResult(
                    page_number=page_num,
                    words=words,
                    raw_text=raw_text,
                    confidence=page_conf,
                ))

            except Exception as exc:
                logger.warning("Tesseract OCR failed on page %d: %s", page_num, exc)
                page_results.append(OcrPageResult(
                    page_number=page_num,
                    raw_text="",
                    confidence=0.0,
                ))

        # Aggregate results
        all_text = "\n\n".join(p.raw_text for p in page_results if p.raw_text)
        page_texts = [p.raw_text for p in page_results]
        page_confs = [p.confidence for p in page_results]
        avg_conf = sum(page_confs) / len(page_confs) if page_confs else 0.0

        logger.info(
            "Tesseract OCR complete: %d pages, %d chars, avg_confidence=%.2f",
            len(page_results), len(all_text), avg_conf,
        )

        return OcrOutput(
            raw_text=all_text,
            page_texts=page_texts,
            confidence=avg_conf,
            page_confidences=page_confs,
        )

    def _extract_words_hocr(
        self, image: PILImage.Image, pytesseract: Any,
    ) -> list[OcrWord]:
        """Extract words using Tesseract's HOCR output with confidence filtering.

        Adapted from unstructured's ``image_to_data_with_character_confidence_filter``
        and ``hocr_to_dataframe``.
        """
        try:
            hocr: bytes = pytesseract.image_to_pdf_or_hocr(
                image,
                lang=self._language,
                config="-c hocr_char_boxes=1",
                extension="hocr",
            )
        except Exception as exc:
            logger.warning("Tesseract HOCR extraction failed: %s", exc)
            # Fallback to simple text extraction
            return self._extract_words_simple(image, pytesseract)

        if not hocr:
            return []

        return self._parse_hocr(hocr)

    def _parse_hocr(self, hocr: bytes) -> list[OcrWord]:
        """Parse HOCR XML to extract words with bounding boxes and confidence.

        Adapted from unstructured's ``hocr_to_dataframe`` and
        ``extract_word_from_hocr``.
        """
        words: list[OcrWord] = []
        try:
            root = ElementTree.fromstring(hocr)
        except ElementTree.ParseError as exc:
            logger.warning("HOCR parse failed: %s", exc)
            return []

        # Find all word spans (ocrx_word class)
        for elem in root.iter():
            if elem.get("class") != "ocrx_word":
                continue

            title = elem.get("title", "")
            bbox_match = _RE_BBOX.search(title)
            if not bbox_match:
                continue

            # Extract word text with character confidence filtering
            text = self._extract_word_text(elem)
            if not text:
                continue

            left, top, right, bottom = (int(x) for x in bbox_match.groups())

            # Extract word-level confidence
            conf_match = _RE_CONF.search(title)
            confidence = float(conf_match.group(1)) / 100 if conf_match else 0.0

            words.append(OcrWord(
                text=text,
                left=left,
                top=top,
                width=right - left,
                height=bottom - top,
                confidence=confidence,
            ))

        return words

    def _extract_word_text(self, word_elem: ElementTree.Element) -> str:
        """Extract text from an HOCR word element, filtering low-confidence chars.

        Adapted from unstructured's ``extract_word_from_hocr``.
        """
        # Look for character-level spans (ocrx_cinfo)
        char_spans = [
            elem for elem in word_elem.iter()
            if elem.get("class") == "ocrx_cinfo"
        ]

        if not char_spans:
            # No character-level data — use the word text directly
            return (word_elem.text or "").strip()

        chars: list[str] = []
        for char_span in char_spans:
            char = char_span.text
            if not char:
                continue

            # Filter by character confidence
            title = char_span.get("title", "")
            conf_match = _RE_CONF.search(title)
            if conf_match:
                char_conf = float(conf_match.group(1)) / 100
                if char_conf < self._char_confidence_threshold:
                    continue

            chars.append(char)

        return "".join(chars)

    def _extract_words_simple(
        self, image: PILImage.Image, pytesseract: Any,
    ) -> list[OcrWord]:
        """Fallback: simple text extraction without HOCR (less accurate)."""
        try:
            text = pytesseract.image_to_string(image, lang=self._language)
            if text and text.strip():
                return [OcrWord(
                    text=text.strip(),
                    left=0, top=0, width=0, height=0,
                    confidence=0.5,
                )]
        except Exception as exc:
            logger.warning("Tesseract simple extraction failed: %s", exc)
        return []

    @staticmethod
    def _words_to_text(words: list[OcrWord]) -> str:
        """Convert sorted words into readable text with line breaks.

        Groups words into lines based on vertical position proximity.
        """
        if not words:
            return ""

        lines: list[list[str]] = []
        current_line: list[str] = []
        current_top = words[0].top
        line_height = max(w.height for w in words) if words else 20

        for word in words:
            # New line if vertical gap exceeds half the line height
            if abs(word.top - current_top) > line_height * 0.5 and current_line:
                lines.append(current_line)
                current_line = []
                current_top = word.top
            current_line.append(word.text)

        if current_line:
            lines.append(current_line)

        return "\n".join(" ".join(line) for line in lines)


def _zoom_image(image: PILImage.Image, zoom: float) -> PILImage.Image:
    """Scale an image by a zoom factor for better OCR accuracy.

    Adapted from unstructured's ``zoom_image`` but uses PIL instead of cv2
    to avoid adding opencv as a dependency.
    """
    if zoom <= 0 or abs(zoom - 1.0) < 0.01:
        return image

    new_width = int(image.width * zoom)
    new_height = int(image.height * zoom)
    resample = getattr(PILImage, "LANCZOS", getattr(PILImage, "ANTIALIAS", 1))
    return image.resize((new_width, new_height), resample)
