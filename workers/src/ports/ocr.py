from __future__ import annotations

from dataclasses import dataclass, field
from typing import Protocol


@dataclass
class OcrResult:
    raw_text: str
    page_count: int
    confidence: float  # 0.0–1.0
    page_texts: list[str] = field(default_factory=list)  # per-page OCR text
    page_confidences: list[float] = field(default_factory=list)  # per-page confidence


class OcrProvider(Protocol):
    async def extract_text(self, pdf_bytes: bytes) -> OcrResult: ...
