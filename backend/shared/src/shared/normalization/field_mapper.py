"""FieldMapper -- resolve raw labels to canonical fields using 4 match modes.

Supports runtime fallback: checks org mappings first, then system mappings.
"""

from __future__ import annotations

import re
from typing import Any

from shared.normalization._utils import normalize_text, vendor_matches
from shared.normalization.types import MappingResult


class FieldMapper:
    """Resolve raw labels to canonical fields.

    Constructor:
        org_mappings: list of OrgTermMapping objects (checked first)
        org_fields: list of OrgCanonicalField objects
        system_mappings: list of SystemTermMapping objects (fallback)
        system_fields: list of SystemCanonicalField objects (fallback)

    Precedence: org vendor-specific > org global > system vendor-specific
                > system global > unresolved
    """

    def __init__(
        self,
        org_mappings: list[Any],
        org_fields: list[Any],
        system_mappings: list[Any] | None = None,
        system_fields: list[Any] | None = None,
    ) -> None:
        self._org_mappings = sorted(org_mappings, key=lambda m: m.priority, reverse=True)
        self._system_mappings = sorted(
            system_mappings or [], key=lambda m: m.priority, reverse=True
        )
        # Merge field maps — org fields override system fields for same ID
        self._field_map: dict[str, Any] = {}
        for f in (system_fields or []):
            self._field_map[f.id] = f
        for f in org_fields:
            self._field_map[f.id] = f

        # Build field_key → field lookup for direct canonical key matching.
        # When the raw label is already a canonical field key (e.g., LLM
        # output uses "quantity" directly), we resolve it without needing
        # an explicit term mapping.
        self._field_by_key: dict[tuple[str, str], Any] = {}
        for f in (system_fields or []):
            if f.is_active:
                self._field_by_key[(f.section_type, f.field_key.lower())] = f
        for f in org_fields:
            if f.is_active:
                self._field_by_key[(f.section_type, f.field_key.lower())] = f

    def map_label(
        self,
        raw_label: str,
        section_type: str,
        vendor_name: str | None = None,
    ) -> MappingResult:
        """Resolve a raw label to a canonical field.

        Checks org mappings first, then falls back to system mappings.
        Returns MappingResult with status = "matched", "excluded", or "unresolved".
        """
        # Try org mappings first
        result = self._match_in(self._org_mappings, raw_label, section_type, vendor_name, "org")
        if result:
            return result

        # Fall back to system mappings
        result = self._match_in(
            self._system_mappings, raw_label, section_type, vendor_name, "system_fallback"
        )
        if result:
            return result

        # Direct field key match — when the raw label IS already a canonical
        # field key (e.g., LLM output uses "quantity" directly), resolve it
        # without needing an explicit term mapping.
        field = self._field_by_key.get((section_type, raw_label.lower()))
        if field:
            return MappingResult(
                status="matched",
                canonical_field_id=field.id,
                canonical_field_key=field.field_key,
                cast_options={},
                source="direct_field_key",
            )

        return MappingResult(status="unresolved")

    def _match_in(
        self,
        mappings: list[Any],
        raw_label: str,
        section_type: str,
        vendor_name: str | None,
        source: str,
    ) -> MappingResult | None:
        """Try to match a raw label against a list of mappings."""
        for mapping in mappings:
            if not mapping.is_active:
                continue
            if mapping.section_type != section_type:
                continue
            if not self._matches(raw_label, mapping, vendor_name):
                continue

            if mapping.is_ignored:
                return MappingResult(status="excluded", mapping_id=mapping.id, source=source)

            field_obj = self._field_map.get(mapping.canonical_field_id)
            return MappingResult(
                status="matched",
                canonical_field_id=mapping.canonical_field_id,
                canonical_field_key=field_obj.field_key if field_obj else None,
                cast_options=mapping.cast_options or {},
                mapping_id=mapping.id,
                source=source,
            )

        return None

    def _matches(self, raw_label: str, mapping: Any, vendor_name: str | None) -> bool:
        """Check if a mapping matches the given raw_label and vendor context."""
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
