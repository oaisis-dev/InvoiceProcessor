"""Tesseract OCR — local fallback for when multimodal Gemini is unavailable.

Only used on the engine's on-error path (Gemini timeout / rate-limit /
5xx / quota exhausted). The primary flow uses multimodal Gemini directly,
which handles scanned PDFs better than Tesseract + text-only LLM. This
module keeps the service functional when Gemini is down.

Requires the Tesseract binary to be installed on the host. See
`apps/ocr-service/README.md` for OS-specific install instructions. If the
binary is missing, `TesseractNotAvailableError` is raised on the first call
so the engine can surface a clean 503.
"""

from __future__ import annotations

import io
import logging
from dataclasses import dataclass, field

from PIL import Image

logger = logging.getLogger(__name__)


class TesseractNotAvailableError(RuntimeError):
    """Tesseract binary couldn't be invoked. Install it locally or accept
    that the on-error OCR fallback will raise a 503 instead."""


@dataclass
class OcrResult:
    """Shape mirrors the old worker's `OcrResult` — per-page texts +
    per-page confidence scores."""

    page_texts: list[str] = field(default_factory=list)
    page_confidences: list[float] = field(default_factory=list)
    confidence: float = 0.0

    @property
    def raw_text(self) -> str:
        """Concatenate all page texts with a newline separator. Matches the
        old worker's `ParsedDocument.raw_text` convention so the extraction
        engine's text-path prompt builder works unchanged."""
        return "\n".join(self.page_texts)


class TesseractOcrProvider:
    """Thin wrapper around pytesseract. Runs Tesseract on each page-image
    and returns per-page texts + average character confidence.

    Lazy-imports `pytesseract` so the OCR service can start even when the
    Tesseract binary isn't installed — the error only surfaces when the
    fallback actually fires.
    """

    def __init__(self, language: str = "eng") -> None:
        self._language = language

    def extract_text(self, page_images: list[bytes]) -> OcrResult:
        """Run Tesseract on each page image. Returns an empty `OcrResult`
        when `page_images` is empty (no pages to OCR). Raises
        `TesseractNotAvailableError` when the Tesseract binary is missing —
        callers should catch and surface a 503."""
        if not page_images:
            return OcrResult()

        try:
            import pytesseract
        except ImportError as exc:
            raise TesseractNotAvailableError(
                "pytesseract is not installed"
            ) from exc

        texts: list[str] = []
        confidences: list[float] = []

        for page_index, image_bytes in enumerate(page_images):
            try:
                image = Image.open(io.BytesIO(image_bytes))
                # `image_to_data` returns per-word confidence alongside the
                # text — more signal than `image_to_string`, same cost.
                data = pytesseract.image_to_data(
                    image,
                    lang=self._language,
                    output_type=pytesseract.Output.DICT,
                )
            except pytesseract.TesseractNotFoundError as exc:  # type: ignore[attr-defined]
                raise TesseractNotAvailableError(
                    "Tesseract binary not found on PATH; install tesseract-ocr"
                ) from exc
            except Exception:
                logger.exception(
                    "Tesseract failed on page %d; continuing with empty text",
                    page_index + 1,
                )
                texts.append("")
                confidences.append(0.0)
                continue

            page_text = " ".join(w for w in data["text"] if w and w.strip())
            page_confs = [
                float(c)
                for c in data["conf"]
                if isinstance(c, (int, float)) or (isinstance(c, str) and c not in ("", "-1"))
            ]
            avg_conf = (
                sum(page_confs) / len(page_confs) if page_confs else 0.0
            )

            texts.append(page_text)
            confidences.append(avg_conf)

        overall = sum(confidences) / len(confidences) if confidences else 0.0
        logger.info(
            "Tesseract OCR: %d pages, overall confidence=%.1f",
            len(texts),
            overall,
        )
        return OcrResult(
            page_texts=texts,
            page_confidences=confidences,
            confidence=overall,
        )
