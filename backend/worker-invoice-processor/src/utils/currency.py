"""Currency-aware amount parsing with decimal separator auto-detection.

Replaces the hardcoded ``$``-only stripping in ``_coerce_price`` (extract.py)
and ``_parse_currency`` (validate.py) with a single utility that handles any
currency symbol, ISO 4217 code, and both US and EU numeric formats.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

# Unicode currency symbols we recognise
_CURRENCY_SYMBOLS: frozenset[str] = frozenset("$€£¥₹₩₺₽₫₱₴₨")

_SYMBOL_TO_ISO: dict[str, str] = {
    "$": "USD",
    "€": "EUR",
    "£": "GBP",
    "¥": "JPY",
    "₹": "INR",
    "₩": "KRW",
    "₺": "TRY",
    "₽": "RUB",
    "₫": "VND",
    "₱": "PHP",
    "₴": "UAH",
    "₨": "PKR",
}

# 3-letter ISO 4217 codes that may appear as prefix/suffix
_ISO_CODE_RE = re.compile(r"^([A-Z]{3})\s+|\s+([A-Z]{3})$")


def _strip_currency(s: str) -> tuple[str, str | None, str | None]:
    """Remove a leading/trailing currency symbol or ISO code.

    Returns ``(numeric_string, detected_currency_code_or_None, raw_symbol_or_None)``.
    """
    s = s.strip()
    currency: str | None = None
    symbol: str | None = None

    # Check for symbol (single char like $ € £)
    if s and s[0] in _CURRENCY_SYMBOLS:
        symbol = s[0]
        currency = _SYMBOL_TO_ISO.get(s[0])
        s = s[1:].lstrip()
    elif s and s[-1] in _CURRENCY_SYMBOLS:
        symbol = s[-1]
        currency = _SYMBOL_TO_ISO.get(s[-1])
        s = s[:-1].rstrip()
    else:
        # Check for 3-letter ISO code
        m = _ISO_CODE_RE.search(s)
        if m:
            currency = m.group(1) or m.group(2)
            s = _ISO_CODE_RE.sub("", s).strip()

    return s, currency, symbol


def _normalize_number(s: str) -> float:
    """Convert a numeric string with auto-detected decimal separator to float.

    Heuristic:
    1. Both ``.`` and ``,`` present → the **last** one is the decimal separator.
    2. Only ``,`` present:
       - Every group after a comma has exactly 3 digits → thousands separators.
       - Otherwise → comma is the decimal separator.
    3. Only ``.`` present → always treated as decimal (US default).
    4. No separators → plain integer / float.
    """
    # Strip whitespace used as thousands separator in some locales
    s = s.replace("\u00a0", "").replace(" ", "").strip()

    has_dot = "." in s
    has_comma = "," in s

    if has_dot and has_comma:
        last_dot = s.rfind(".")
        last_comma = s.rfind(",")
        if last_dot > last_comma:
            # US: 1,234.56
            return float(s.replace(",", ""))
        # EU: 1.234,56
        return float(s.replace(".", "").replace(",", "."))

    if has_comma and not has_dot:
        parts = s.split(",")
        # All groups after the first comma have exactly 3 digits → thousands
        if all(len(p) == 3 for p in parts[1:]):
            return float(s.replace(",", ""))
        # Otherwise comma is decimal: "1234,56"
        return float(s.replace(",", "."))

    # Dot-only or no separators: standard float parse
    return float(s)


@dataclass(frozen=True, slots=True)
class CurrencyParseResult:
    """Result of parsing a currency string."""

    amount: float
    currency: str | None  # ISO 4217 code or None
    symbol: str | None = None  # Original symbol found (e.g. '$', '€')


def parse_currency(value: object) -> CurrencyParseResult | None:
    """Parse a currency string, returning both the numeric amount and the
    detected currency code.

    Returns ``None`` when *value* is ``None`` or unparseable.
    """
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return CurrencyParseResult(amount=float(value), currency=None)
    s = str(value).strip()
    if not s:
        return None
    try:
        numeric, currency, symbol = _strip_currency(s)
        amount = _normalize_number(numeric)
        return CurrencyParseResult(amount=amount, currency=currency, symbol=symbol)
    except (ValueError, TypeError):
        return None


def parse_amount(value: object) -> float | None:
    """Parse a currency string to a plain ``float``.

    Drop-in replacement for ``_coerce_price()`` — returns ``None`` on failure.
    """
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    result = parse_currency(value)
    return result.amount if result is not None else None


def parse_amount_or_zero(value: object) -> float:
    """Parse a currency string to ``float``, returning ``0.0`` on failure.

    Drop-in replacement for ``ValidateStep._parse_currency()``.
    """
    amount = parse_amount(value)
    return amount if amount is not None else 0.0
