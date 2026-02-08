"""Sysco invoice line item parser.

Adapted from backend/Vendor_Processing/sysco.py — regex-based parser
for Sysco invoice line items from OCR text.
"""

from __future__ import annotations

import re
from typing import Any

from src.utils.logging import get_logger

logger = get_logger(__name__)


def _validate_quantity(qty: str) -> int | str:
    match = re.match(r"(\d+)", qty.strip())
    if match:
        return int(match.group(1))
    logger.debug("Invalid quantity format: '%s'", qty)
    return "N/A"


def _validate_pack_size(value: str) -> tuple[str, str]:
    """Parse pack-size formats into (pack, size).

    Supported formats:
    - Numeric: '65' -> '6', '5'
    - Decimal: '619.6' -> '6', '19.6'
    - Dash: '1012-14' -> '10', '12-14'
    - AlphaNumeric: 'ONLY18' -> 'ONLY', '18'
    """
    value = value.strip()

    try:
        # Alpha + numeric (e.g., ONLY18)
        match = re.match(r"^([A-Za-z\-]+)(\d+)$", value)
        if match:
            return match.group(1), match.group(2)

        # Dash like 1012-14
        match = re.match(r"^(\d{2})(\d+-\d+)$", value)
        if match:
            return match.group(1), match.group(2)

        # Standard numeric or decimal (e.g., 619.6, 65)
        if re.match(r"^\d+(\.\d+)?$", value):
            return value[0], value[1:]

    except Exception as e:
        logger.debug("Pack-size parsing error: %s", e)

    return "N/A", "N/A"


class SyscoParser:
    """Parses Sysco invoice OCR text into structured line items."""

    PATTERN = re.compile(
        r"^\s*(\w)\s+(\d+)\s*([a-zA-Z]*?)\s*([a-zA-Z]*)\s+([\d\.-]*)"
        r"\s*([Ll][Bb]|[Gg][Aa][lL]|[oO][zZ]|[cC][tT]|#[Aa][vV][gG]|#|[oO][nN][lL][yY]|[fF][tT])"
        r"(.*)[ ]+(\d+)\s+([\d\.]+)\s+([\d\.]+)"
    )
    T_WT_PATTERN = re.compile(r"[tT]/[wW][tT]=+\s*(\d+[\.\d]*)")

    def parse(self, raw_text: str) -> list[dict[str, Any]]:
        items: list[dict[str, Any]] = []
        lines = raw_text.splitlines()

        for line in lines:
            match = self.PATTERN.search(line)
            if match:
                quantity = _validate_quantity(match.group(2))
                pack, size = _validate_pack_size(match.group(5).strip())

                item: dict[str, Any] = {
                    "qty": quantity,
                    "pack": pack,
                    "size": size,
                    "unit": match.group(6).strip(),
                    "description": match.group(7).strip(),
                    "item_code": match.group(8).strip(),
                    "unit_price": match.group(9).strip(),
                    "extended_price": match.group(10).strip(),
                }
                items.append(item)

            # T/WT override
            t_match = self.T_WT_PATTERN.search(line)
            if t_match and items:
                items[-1]["size"] = t_match.group(1).strip()

        logger.info("Sysco parser extracted %d line items", len(items))
        return items
