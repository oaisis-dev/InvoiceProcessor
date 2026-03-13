"""OcrProvider implementation using Google Cloud Vision API.

Adapted from backend/AI_Processing/gv.py — grid-based row/column grouping
algorithm (extract_structured_text_with_google_vision2) that produces
tabular-friendly OCR output from invoice PDFs.

Key changes from the original:
- Accepts raw bytes instead of file paths (Cloud Run friendly)
- Uses Application Default Credentials instead of service account JSON
- Async interface matching OcrProvider protocol
- Returns OcrResult dataclass with confidence score
"""

from __future__ import annotations

import asyncio
from typing import Any

import fitz  # PyMuPDF
from google.cloud import vision

from src.domain.exceptions import ProviderError
from src.ports.ocr import OcrResult
from src.utils.logging import get_logger
from src.utils.retry import adapter_retry, with_timeout

logger = get_logger(__name__)


class GoogleVisionOcrProvider:
    """Google Cloud Vision OCR with grid-based text layout reconstruction."""

    def __init__(
        self,
        row_tolerance: int = 15,
        col_tolerance: int = 25,
        timeout: float = 120.0,
        max_retries: int = 3,
    ) -> None:
        self._row_tolerance = row_tolerance
        self._col_tolerance = col_tolerance
        self._timeout = timeout
        self._max_retries = max_retries
        self._client: vision.ImageAnnotatorClient | None = None

    def _get_client(self) -> vision.ImageAnnotatorClient:
        if self._client is None:
            self._client = vision.ImageAnnotatorClient()
        return self._client

    async def extract_text(self, pdf_bytes: bytes) -> OcrResult:
        """Extract structured text from a PDF using Vision API with grid grouping."""
        async for attempt in adapter_retry(max_attempts=self._max_retries):
            with attempt:
                try:
                    result: OcrResult = await with_timeout(
                        asyncio.to_thread(self._extract_sync, pdf_bytes),
                        timeout=self._timeout,
                        operation_name="Vision OCR",
                    )
                    return result
                except ProviderError:
                    raise
                except Exception as exc:
                    logger.error("Vision OCR failed: %s", exc)
                    raise ProviderError(f"Vision OCR failed: {exc}") from exc
        raise ProviderError("Vision OCR failed after retries")  # unreachable

    def _extract_sync(self, pdf_bytes: bytes) -> OcrResult:
        client = self._get_client()
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
        page_count = len(doc)
        structured_output: list[str] = []
        page_confidences: list[float] = []
        total_confidence = 0.0
        confidence_pages = 0

        try:
            for i, page in enumerate(doc):
                logger.debug("Processing page %d/%d", i + 1, page_count)
                pix = page.get_pixmap(dpi=300)
                img_bytes = pix.tobytes("png")
                image = vision.Image(content=img_bytes)

                response = client.document_text_detection(image=image)
                if response.error.message:
                    raise ProviderError(
                        f"Vision API error on page {i + 1}: {response.error.message}"
                    )

                page_text, page_confidence = self._process_page_grid(response)
                structured_output.append(page_text)
                page_confidences.append(round(page_confidence, 4))
                if page_confidence > 0:
                    total_confidence += page_confidence
                    confidence_pages += 1
        finally:
            doc.close()

        raw_text = "\n".join(structured_output).strip()
        avg_confidence = total_confidence / confidence_pages if confidence_pages else 0.0

        low_pages = [
            i + 1 for i, c in enumerate(page_confidences) if 0 < c < 0.80
        ]
        if low_pages:
            logger.warning(
                "Low OCR confidence on page(s) %s: %s",
                low_pages,
                [page_confidences[p - 1] for p in low_pages],
            )

        logger.info(
            "OCR complete: %d pages, %d chars, confidence=%.2f",
            page_count,
            len(raw_text),
            avg_confidence,
        )
        return OcrResult(
            raw_text=raw_text,
            page_count=page_count,
            confidence=round(avg_confidence, 4),
            page_texts=structured_output,
            page_confidences=page_confidences,
        )

    def _process_page_grid(
        self, response: Any
    ) -> tuple[str, float]:
        """Grid-based row/column grouping algorithm.

        Groups words into rows by y-coordinate proximity, then into columns
        by x-coordinate proximity. Produces tab-separated columnar output
        that preserves the table layout of invoices.
        """
        words: list[tuple[int, int, str, float]] = []

        for page_data in response.full_text_annotation.pages:
            for block in page_data.blocks:
                for paragraph in block.paragraphs:
                    for word in paragraph.words:
                        text = "".join(s.text for s in word.symbols)
                        bbox = word.bounding_box.vertices
                        x = bbox[0].x
                        y = bbox[0].y
                        word_conf = word.confidence if hasattr(word, "confidence") else 0.0
                        words.append((x, y, text, word_conf))

        if not words:
            return "", 0.0

        avg_conf = sum(w[3] for w in words) / len(words)

        # Sort by y-coordinate first
        words.sort(key=lambda w: w[1])

        # Group into rows by y-proximity (running-average anchor)
        rows: list[dict[str, Any]] = []
        for x, y, text, _ in words:
            placed = False
            for row in rows:
                if abs(row["y"] - y) <= self._row_tolerance:
                    row["words"].append((x, text))
                    # Update anchor to running average so the row
                    # "follows" the true centre of its members
                    n = len(row["words"])
                    row["y"] = (row["y"] * (n - 1) + y) / n
                    placed = True
                    break
            if not placed:
                rows.append({"y": y, "words": [(x, text)]})

        # Within each row, group into columns by x-proximity
        lines: list[str] = []
        for row in rows:
            row_words: list[tuple[int, str]] = row["words"]
            row_words.sort()
            columns: list[dict[str, Any]] = []
            for x, word in row_words:
                placed = False
                for col in columns:
                    if abs(col["x"] - x) <= self._col_tolerance:
                        col["words"].append(word)
                        placed = True
                        break
                if not placed:
                    columns.append({"x": x, "words": [word]})

            line = "    ".join(" ".join(col["words"]) for col in columns)
            lines.append(line)

        return "\n".join(lines), avg_conf
