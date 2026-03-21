"""ValueCaster -- cast raw strings to typed values using resolved settings.

Dispatches on canonical_value_types.base_kind (5 paths: text, numeric, date, boolean, json).
Graceful failure: returns CastResult(success=False) with raw value preserved, never throws.
"""

from __future__ import annotations

import json
import re
from datetime import datetime
from typing import Any

from shared.normalization.types import CastResult, EffectiveSettings

# Date format tokens -> Python strftime directives
_DATE_TOKENS: dict[str, str] = {
    "YYYY": "%Y",
    "YY": "%y",
    "MM": "%m",
    "DD": "%d",
}

# Known date patterns for auto-detection (ordered by likelihood)
_AUTO_DATE_FORMATS: list[str] = [
    "MM/DD/YYYY",
    "YYYY-MM-DD",
    "DD/MM/YYYY",
    "DD.MM.YYYY",
    "MM-DD-YYYY",
    "YYYY/MM/DD",
    "DD-MM-YYYY",
]

# Regex patterns to suggest a format from a raw value
_DATE_PATTERN_HINTS: list[tuple[str, str]] = [
    (r"^\d{4}-\d{2}-\d{2}$", "YYYY-MM-DD"),
    (r"^\d{2}/\d{2}/\d{4}$", "MM/DD/YYYY"),  # or DD/MM/YYYY -- ambiguous
    (r"^\d{2}\.\d{2}\.\d{4}$", "DD.MM.YYYY"),
    (r"^\d{2}-\d{2}-\d{4}$", "MM-DD-YYYY"),
    (r"^\d{4}/\d{2}/\d{2}$", "YYYY/MM/DD"),
]


def _format_to_strftime(fmt: str) -> str:
    """Convert a display format like 'DD.MM.YYYY' to Python strftime '%d.%m.%Y'."""
    result = fmt
    for token, directive in sorted(_DATE_TOKENS.items(), key=lambda x: -len(x[0])):
        result = result.replace(token, directive)
    return result


def _suggest_date_format(raw_value: str) -> str | None:
    """Guess what format a date string might be in."""
    for pattern, fmt in _DATE_PATTERN_HINTS:
        if re.match(pattern, raw_value.strip()):
            return fmt
    return None


class ValueCaster:
    """Cast raw values to typed values based on base_kind and settings.

    Stateless -- all context passed per call.
    """

    def cast(
        self,
        raw_value: str,
        base_kind: str,
        parse_hint: dict[str, Any] | None = None,
        settings: EffectiveSettings | None = None,
    ) -> CastResult:
        """Cast a raw string value to the appropriate type.

        Args:
            raw_value: The raw string from LLM extraction
            base_kind: One of 'text', 'numeric', 'date', 'boolean', 'json'
            parse_hint: From canonical_value_types.parse_hint (e.g. {"strip_symbols": true})
            settings: Resolved effective settings for this field/mapping

        Returns:
            CastResult with success=True/False. On failure, raw_value is preserved.
        """
        if settings is None:
            settings = EffectiveSettings()
        if parse_hint is None:
            parse_hint = {}

        raw_str = str(raw_value).strip() if raw_value is not None else ""
        if not raw_str:
            return CastResult(success=True, raw_value=raw_str, parsed_value=None)

        try:
            if base_kind == "text":
                return self._cast_text(raw_str)
            elif base_kind == "numeric":
                return self._cast_numeric(raw_str, parse_hint, settings)
            elif base_kind == "date":
                return self._cast_date(raw_str, settings)
            elif base_kind == "boolean":
                return self._cast_boolean(raw_str)
            elif base_kind == "json":
                return self._cast_json(raw_str)
            else:
                return CastResult(success=True, raw_value=raw_str, parsed_value=raw_str)
        except Exception as e:
            return CastResult(
                success=False,
                raw_value=raw_str,
                error=str(e),
            )

    def _cast_text(self, raw_str: str) -> CastResult:
        return CastResult(success=True, raw_value=raw_str, parsed_value=raw_str)

    def _cast_numeric(
        self,
        raw_str: str,
        parse_hint: dict[str, Any],
        settings: EffectiveSettings,
    ) -> CastResult:
        """Parse numeric values, handling currency symbols and decimal separators."""
        s = raw_str

        # Strip currency symbols if parse_hint says to
        if parse_hint.get("strip_symbols", False):
            s = re.sub(r"[^\d.,\-\s]", "", s).strip()

        if not s:
            return CastResult(success=True, raw_value=raw_str, parsed_value=None)

        decimal_sep = settings.decimal_separator
        thousands_sep = settings.thousands_separator

        try:
            if decimal_sep == "auto" or thousands_sep == "auto":
                # Use auto-detection heuristic
                value = self._auto_parse_number(s)
            else:
                # Explicit separators
                if thousands_sep:
                    s = s.replace(thousands_sep, "")
                if decimal_sep and decimal_sep != ".":
                    s = s.replace(decimal_sep, ".")
                value = float(s)

            return CastResult(success=True, raw_value=raw_str, parsed_value=round(value, 4))
        except (ValueError, TypeError):
            return CastResult(
                success=False,
                raw_value=raw_str,
                error="numeric_parse_failed",
            )

    def _auto_parse_number(self, s: str) -> float:
        """Auto-detect decimal separator. Reuses logic from workers/src/utils/currency.py."""
        s = s.replace("\u00a0", "").replace(" ", "").strip()

        has_dot = "." in s
        has_comma = "," in s

        if has_dot and has_comma:
            last_dot = s.rfind(".")
            last_comma = s.rfind(",")
            if last_dot > last_comma:
                return float(s.replace(",", ""))
            return float(s.replace(".", "").replace(",", "."))

        if has_comma and not has_dot:
            parts = s.split(",")
            if all(len(p) == 3 for p in parts[1:]):
                return float(s.replace(",", ""))
            return float(s.replace(",", "."))

        return float(s)

    def _cast_date(self, raw_str: str, settings: EffectiveSettings) -> CastResult:
        """Parse date strings using configured or auto-detected format."""
        fmt = settings.date_input_format

        if fmt == "auto":
            return self._auto_parse_date(raw_str)

        strftime_fmt = _format_to_strftime(fmt)
        try:
            parsed = datetime.strptime(raw_str, strftime_fmt)
            return CastResult(
                success=True,
                raw_value=raw_str,
                parsed_value=parsed.strftime("%Y-%m-%d"),
            )
        except ValueError:
            suggested = _suggest_date_format(raw_str)
            return CastResult(
                success=False,
                raw_value=raw_str,
                error="date_format_mismatch",
                attempted_format=fmt,
                suggested_format=suggested,
            )

    def _auto_parse_date(self, raw_str: str) -> CastResult:
        """Try all known date formats until one works."""
        for fmt in _AUTO_DATE_FORMATS:
            strftime_fmt = _format_to_strftime(fmt)
            try:
                parsed = datetime.strptime(raw_str, strftime_fmt)
                return CastResult(
                    success=True,
                    raw_value=raw_str,
                    parsed_value=parsed.strftime("%Y-%m-%d"),
                )
            except ValueError:
                continue

        suggested = _suggest_date_format(raw_str)
        return CastResult(
            success=False,
            raw_value=raw_str,
            error="date_format_unrecognized",
            suggested_format=suggested,
        )

    def _cast_boolean(self, raw_str: str) -> CastResult:
        lower = raw_str.lower()
        if lower in ("true", "yes", "1", "y", "on"):
            return CastResult(success=True, raw_value=raw_str, parsed_value=True)
        if lower in ("false", "no", "0", "n", "off"):
            return CastResult(success=True, raw_value=raw_str, parsed_value=False)
        return CastResult(
            success=False,
            raw_value=raw_str,
            error="boolean_parse_failed",
        )

    def _cast_json(self, raw_str: str) -> CastResult:
        try:
            parsed = json.loads(raw_str)
            return CastResult(success=True, raw_value=raw_str, parsed_value=parsed)
        except json.JSONDecodeError:
            return CastResult(
                success=False,
                raw_value=raw_str,
                error="json_parse_failed",
            )
