"""FieldMapper -- resolve raw labels to canonical fields using 4 match modes."""

from __future__ import annotations

import re
from typing import Any

from shared.normalization._utils import normalize_text, vendor_matches
from shared.normalization.types import MappingResult


class FieldMapper:
    """Resolve raw labels to canonical fields.

    Constructor:
        mappings: list of OrgTermMapping (or SystemTermMapping) objects
        fields: list of OrgCanonicalField (or SystemCanonicalField) objects

    Precedence: vendor-specific (higher priority) > global > unresolved
    """

    def __init__(self, mappings: list[Any], fields: list[Any]) -> None:
        self._mappings = sorted(mappings, key=lambda m: m.priority, reverse=True)
        self._field_map: dict[str, Any] = {f.id: f for f in fields}

    def map_label(
        self,
        raw_label: str,
        section_type: str,
        vendor_name: str | None = None,
    ) -> MappingResult:
        """Resolve a raw label to a canonical field.

        Returns MappingResult with status = "matched", "excluded", or "unresolved".
        """
        for mapping in self._mappings:
            if not mapping.is_active:
                continue
            if mapping.section_type != section_type:
                continue
            if not self._matches(raw_label, mapping, vendor_name):
                continue

            # Match found
            if mapping.is_ignored:
                return MappingResult(status="excluded", mapping_id=mapping.id)

            field_obj = self._field_map.get(mapping.canonical_field_id)
            return MappingResult(
                status="matched",
                canonical_field_id=mapping.canonical_field_id,
                canonical_field_key=field_obj.field_key if field_obj else None,
                cast_options=mapping.cast_options or {},
                mapping_id=mapping.id,
            )

        return MappingResult(status="unresolved")

    def _matches(self, raw_label: str, mapping: Any, vendor_name: str | None) -> bool:
        """Check if a mapping matches the given raw_label and vendor context."""
        # Vendor filter: if mapping has a vendor pattern, vendor must match
        if mapping.vendor_name_pattern:
            if not vendor_name:
                return False
            if not self._vendor_matches(vendor_name, mapping.vendor_name_pattern):
                return False

        mode = mapping.match_mode
        value = mapping.match_value

        if mode == "exact":
            return raw_label.lower() == value.lower()
        elif mode == "normalized_exact":
            return normalize_text(raw_label) == normalize_text(value)
        elif mode == "contains":
            return value.lower() in raw_label.lower()
        elif mode == "regex":
            try:
                return bool(re.search(value, raw_label, re.IGNORECASE))
            except re.error:
                return False

        return False

    @staticmethod
    def _vendor_matches(vendor_name: str, pattern: str) -> bool:
        """Check if vendor name matches the pattern (case-insensitive, % = wildcard)."""
        return vendor_matches(vendor_name, pattern)
