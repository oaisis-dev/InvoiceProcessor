"""VendorParser Protocol for vendor-specific line item parsing."""

from __future__ import annotations

from typing import Any, Protocol


class VendorParser(Protocol):
    """Vendor-specific parser that extracts structured line items from OCR text."""

    def parse(self, raw_text: str) -> list[dict[str, Any]]: ...
