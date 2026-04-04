"""NormalizationEngine -- orchestrates the 3 normalization passes.

Pass 1: Field canonicalization (raw label -> canonical field + cast value)
Pass 2: Category assignment (line item -> category via rules)
Pass 3: Projection (normalized JSON -> promoted columns)

Pure functions. No DB dependencies.
"""

from __future__ import annotations

from typing import Any

from shared.normalization.category_assigner import CategoryAssigner
from shared.normalization.field_mapper import FieldMapper
from shared.normalization.projector import Projector
from shared.normalization.settings_resolver import SettingsResolver
from shared.normalization.types import (
    CastResult,
    EffectiveSettings,
    NormalizationResult,
    NormalizedLineItem,
    OrgConfig,
    SystemConfig,
)
from shared.normalization.value_caster import ValueCaster


class NormalizationEngine:
    """Orchestrates deterministic invoice normalization."""

    def __init__(self) -> None:
        self._caster = ValueCaster()
        self._resolver = SettingsResolver()

    def normalize(
        self,
        raw_extraction: dict[str, Any],
        org_config: OrgConfig,
        system_config: SystemConfig | None = None,
        detected_settings: dict[str, str] | None = None,
        system_defaults: dict[str, str] | None = None,
    ) -> NormalizationResult:
        """Normalize a raw extraction using org (and optionally system) config.

        Args:
            raw_extraction: Raw LLM output structured as:
                {"header": {...}, "line_items": [...], "summary": {...}}
            org_config: Org-level fields, mappings, categories, rules, settings
            system_config: System-level config for runtime fallback (Phase 7, optional)

        Returns:
            NormalizationResult with normalized document, promoted columns,
            and lists of unresolved/excluded items.
        """
        # Build components with runtime fallback (org -> system)
        field_mapper = FieldMapper(
            org_mappings=org_config.mappings,
            org_fields=org_config.fields,
            system_mappings=system_config.mappings if system_config else None,
            system_fields=system_config.fields if system_config else None,
        )
        category_assigner = CategoryAssigner(
            org_rules=org_config.category_rules,
            org_categories=org_config.categories,
            system_rules=system_config.category_rules if system_config else None,
            system_categories=system_config.categories if system_config else None,
        )

        # Resolve base settings (tiers 1-4)
        base_settings = self._resolver.resolve_base(
            system_defaults=system_defaults or {},
            org_settings=org_config.org_settings,
            detected_settings=detected_settings,
            vendor_settings=org_config.vendor_settings,
        )

        # Build field lookup for type info — merge system + org (org wins)
        all_fields = list(system_config.fields if system_config else []) + list(org_config.fields)
        field_type_map = self._build_field_type_map(all_fields)

        vendor_name = self._extract_vendor_name(raw_extraction)

        # --- Pass 1: Field canonicalization ---
        normalized_doc: dict[str, Any] = {}
        all_unresolved: list[str] = []
        all_cast_failures: list[CastResult] = []

        # Process header
        raw_header = raw_extraction.get("header", {})
        if isinstance(raw_header, dict):
            normalized_doc["header"] = self._canonicalize_section(
                raw_header, "header", field_mapper, field_type_map,
                base_settings, vendor_name, all_unresolved, all_cast_failures,
            )

        # Process summary
        raw_summary = raw_extraction.get("summary", {})
        if isinstance(raw_summary, dict):
            normalized_doc["summary"] = self._canonicalize_section(
                raw_summary, "summary", field_mapper, field_type_map,
                base_settings, vendor_name, all_unresolved, all_cast_failures,
            )

        # Process line items
        raw_items = raw_extraction.get("line_items", [])
        normalized_items: list[NormalizedLineItem] = []
        all_unresolved_categories: list[str] = []

        for idx, raw_item in enumerate(raw_items if isinstance(raw_items, list) else []):
            if not isinstance(raw_item, dict):
                continue

            item_unresolved: list[str] = []
            item_excluded: list[str] = []
            item_mapping_ids: list[str] = []
            item_cast_failures: list[CastResult] = []

            normalized_payload: dict[str, Any] = {}
            for label, value in raw_item.items():
                result = field_mapper.map_label(label, "line_item", vendor_name)

                if result.status == "matched":
                    if result.mapping_id:
                        item_mapping_ids.append(result.mapping_id)

                    # Resolve per-mapping settings (Tier 4)
                    effective = self._resolver.resolve_for_mapping(
                        base_settings, result.cast_options
                    )

                    # Cast value
                    field_key = result.canonical_field_key or label
                    cast_result = self._cast_value(
                        value, field_key, field_type_map, effective
                    )

                    if cast_result.success:
                        normalized_payload[field_key] = cast_result.parsed_value
                    else:
                        # Preserve raw value on failure
                        normalized_payload[field_key] = cast_result.raw_value
                        item_cast_failures.append(cast_result)
                        all_cast_failures.append(cast_result)

                elif result.status == "excluded":
                    item_excluded.append(label)
                else:
                    item_unresolved.append(label)
                    all_unresolved.append(label)
                    # Preserve raw value for unresolved labels
                    normalized_payload[label] = value

            # --- Pass 2: Category assignment ---
            cat_result = category_assigner.assign(normalized_payload, vendor_name)
            if cat_result.status == "matched":
                normalized_payload["category"] = cat_result.category_code
            elif cat_result.status == "unresolved":
                # Try to look up account info for existing LLM-assigned category
                existing_category = str(normalized_payload.get("category", ""))
                if existing_category:
                    cat_result = category_assigner.lookup_account_by_code(
                        existing_category
                    )
                else:
                    desc = str(normalized_payload.get("description", ""))
                    if desc:
                        all_unresolved_categories.append(desc)

            normalized_items.append(
                NormalizedLineItem(
                    sort_order=idx,
                    normalized_payload=normalized_payload,
                    category=cat_result,
                    unresolved_labels=item_unresolved,
                    excluded_labels=item_excluded,
                    matched_mapping_ids=item_mapping_ids,
                    cast_failures=item_cast_failures,
                )
            )

        normalized_doc["line_items"] = [
            item.normalized_payload for item in normalized_items
        ]

        # --- Pass 3: Projection ---
        promoted = Projector.project(normalized_doc)

        return NormalizationResult(
            normalized_document=normalized_doc,
            promoted_columns=promoted,
            line_items=normalized_items,
            unresolved_labels=all_unresolved,
            unresolved_categories=all_unresolved_categories,
            cast_failures=all_cast_failures,
            effective_settings=base_settings,
        )

    def _canonicalize_section(
        self,
        raw_section: dict[str, Any],
        section_type: str,
        field_mapper: FieldMapper,
        field_type_map: dict[str, tuple[str, dict]],
        base_settings: EffectiveSettings,
        vendor_name: str | None,
        all_unresolved: list[str],
        all_cast_failures: list[CastResult],
    ) -> dict[str, Any]:
        """Canonicalize a header or summary section."""
        normalized: dict[str, Any] = {}

        for label, value in raw_section.items():
            result = field_mapper.map_label(label, section_type, vendor_name)

            if result.status == "matched":
                effective = self._resolver.resolve_for_mapping(
                    base_settings, result.cast_options
                )
                field_key = result.canonical_field_key or label
                cast_result = self._cast_value(
                    value, field_key, field_type_map, effective
                )
                if cast_result.success:
                    normalized[field_key] = cast_result.parsed_value
                else:
                    normalized[field_key] = cast_result.raw_value
                    all_cast_failures.append(cast_result)
            elif result.status == "excluded":
                pass  # Drop excluded fields
            else:
                all_unresolved.append(label)
                normalized[label] = value  # Preserve raw

        return normalized

    def _cast_value(
        self,
        value: Any,
        field_key: str,
        field_type_map: dict[str, tuple[str, dict]],
        settings: EffectiveSettings,
    ) -> CastResult:
        """Cast a value using its field's type info."""
        raw_str = str(value) if value is not None else ""

        type_info = field_type_map.get(field_key)
        if type_info:
            base_kind, parse_hint = type_info
        else:
            base_kind, parse_hint = "text", {}

        return self._caster.cast(raw_str, base_kind, parse_hint, settings)

    @staticmethod
    def _build_field_type_map(
        fields: list[Any],
    ) -> dict[str, tuple[str, dict]]:
        """Build a lookup: field_key -> (base_kind, parse_hint).

        Uses type_metadata on the field if available, otherwise defaults to text.
        """
        result: dict[str, tuple[str, dict]] = {}
        for f in fields:
            # type_metadata should contain base_kind and parse_hint
            meta = getattr(f, "type_metadata", {}) or {}
            base_kind = meta.get("base_kind", "text")
            parse_hint = meta.get("parse_hint", {})
            result[f.field_key] = (base_kind, parse_hint)
        return result

    @staticmethod
    def _extract_vendor_name(raw_extraction: dict[str, Any]) -> str | None:
        """Extract vendor name from raw extraction for vendor-specific matching."""
        header = raw_extraction.get("header", {})
        if isinstance(header, dict):
            return header.get("vendor_name") or header.get("vendor")
        return None
