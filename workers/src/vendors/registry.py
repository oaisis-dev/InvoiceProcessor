"""VendorRegistry — dispatches vendor name to the appropriate parser."""

from __future__ import annotations

from typing import Any

from src.vendors.base import VendorParser
from src.vendors.sysco import SyscoParser
from src.utils.logging import get_logger

logger = get_logger(__name__)


class VendorRegistry:
    """Maps vendor names to vendor-specific parsers."""

    def __init__(self) -> None:
        self._parsers: dict[str, VendorParser] = {
            "sysco": SyscoParser(),
        }

    def get_parser(self, vendor_name: str) -> VendorParser | None:
        """Return a parser for the given vendor, or None if no match."""
        vendor_lower = vendor_name.lower().strip()
        for key, parser in self._parsers.items():
            if key in vendor_lower:
                logger.info("Matched vendor parser: %s for '%s'", key, vendor_name)
                return parser
        logger.info("No vendor-specific parser for '%s'", vendor_name)
        return None
