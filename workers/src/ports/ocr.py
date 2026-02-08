from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol


@dataclass
class OcrResult:
    raw_text: str
    page_count: int
    confidence: float  # 0.0–1.0


class OcrProvider(Protocol):
    async def extract_text(self, pdf_bytes: bytes) -> OcrResult: ...
