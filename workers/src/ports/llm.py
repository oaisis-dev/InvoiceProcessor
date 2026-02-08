from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Protocol


@dataclass
class ExtractionResult:
    invoice_info: dict[str, Any]
    vendor_info: dict[str, Any]
    customer_info: dict[str, Any]
    line_items: list[dict[str, Any]]
    raw_response: str = ""


class LlmExtractor(Protocol):
    async def extract_invoice_data(self, raw_text: str) -> ExtractionResult: ...


class LlmClassifier(Protocol):
    async def classify_items(
        self, items: list[dict[str, Any]]
    ) -> dict[str, str]: ...
