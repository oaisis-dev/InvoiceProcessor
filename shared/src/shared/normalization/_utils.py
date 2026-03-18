"""Shared helpers for normalization modules (vendor matching, text normalization)."""

from __future__ import annotations

import re
import unicodedata


def vendor_matches(vendor_name: str, pattern: str) -> bool:
    """Check if vendor name matches a SQL LIKE-style pattern (case-insensitive, % = wildcard)."""
    placeholder = "\x00"
    pattern_safe = pattern.replace("%", placeholder)
    regex = "^" + re.escape(pattern_safe).replace(placeholder, ".*") + "$"
    return bool(re.match(regex, vendor_name, re.IGNORECASE))


def normalize_text(s: str) -> str:
    """Lowercase, strip accents, collapse whitespace for fuzzy matching."""
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", s.strip().lower())
