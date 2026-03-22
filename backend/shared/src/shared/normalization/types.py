"""Input/output dataclasses for the normalization engine."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


# ---------------------------------------------------------------------------
# Settings
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class NormalizationDefaults:
    """Tier 0 -- hardcoded app defaults matching current behavior."""

    currency_code: str = "USD"
    date_input_format: str = "auto"
    date_display_format: str = "YYYY-MM-DD"
    decimal_separator: str = "auto"
    thousands_separator: str = "auto"


@dataclass
class EffectiveSettings:
    """Resolved settings after merging tiers 0-4."""

    currency_code: str = "USD"
    date_input_format: str = "auto"
    date_display_format: str = "YYYY-MM-DD"
    decimal_separator: str = "auto"
    thousands_separator: str = "auto"


# ---------------------------------------------------------------------------
# Config containers (passed into the engine)
# ---------------------------------------------------------------------------
@dataclass
class OrgConfig:
    """All org-level normalization config needed for one invoice."""

    fields: list[Any] = field(default_factory=list)  # OrgCanonicalField
    mappings: list[Any] = field(default_factory=list)  # OrgTermMapping
    categories: list[Any] = field(default_factory=list)  # OrgCategory
    category_rules: list[Any] = field(default_factory=list)  # OrgCategoryRule
    org_settings: dict[str, str] = field(default_factory=dict)  # Tier 2
    vendor_settings: dict[str, str] = field(default_factory=dict)  # Tier 3


@dataclass
class SystemConfig:
    """System-level config for runtime fallback (Phase 7)."""

    fields: list[Any] = field(default_factory=list)  # SystemCanonicalField
    mappings: list[Any] = field(default_factory=list)  # SystemTermMapping
    categories: list[Any] = field(default_factory=list)  # SystemCategory
    category_rules: list[Any] = field(default_factory=list)  # SystemCategoryRule
    system_settings: dict[str, str] = field(default_factory=dict)  # Tier 1


# ---------------------------------------------------------------------------
# Results
# ---------------------------------------------------------------------------
@dataclass
class MappingResult:
    """Result of resolving a single raw label via FieldMapper."""

    status: str  # "matched", "unresolved", "excluded"
    canonical_field_id: str | None = None
    canonical_field_key: str | None = None
    cast_options: dict[str, Any] = field(default_factory=dict)
    mapping_id: str | None = None
    source: str = "org"  # "org" or "system_fallback"


@dataclass
class CastResult:
    """Result of casting a raw value via ValueCaster."""

    success: bool
    raw_value: str
    parsed_value: Any = None
    error: str | None = None
    attempted_format: str | None = None
    suggested_format: str | None = None


@dataclass
class CategoryResult:
    """Result of assigning a category to a line item."""

    status: str  # "matched", "unresolved"
    category_id: str | None = None
    category_code: str | None = None
    rule_id: str | None = None
    source: str = "org"  # "org" or "system_fallback"
    default_account: int | None = None
    default_sub_account: int | None = None


@dataclass
class NormalizedLineItem:
    """A fully normalized line item."""

    sort_order: int
    normalized_payload: dict[str, Any] = field(default_factory=dict)
    category: CategoryResult | None = None
    unresolved_labels: list[str] = field(default_factory=list)
    excluded_labels: list[str] = field(default_factory=list)
    matched_mapping_ids: list[str] = field(default_factory=list)
    cast_failures: list[CastResult] = field(default_factory=list)


@dataclass
class NormalizationResult:
    """Complete output of NormalizationEngine.normalize()."""

    normalized_document: dict[str, Any] = field(default_factory=dict)
    promoted_columns: dict[str, Any] = field(default_factory=dict)
    line_items: list[NormalizedLineItem] = field(default_factory=list)
    unresolved_labels: list[str] = field(default_factory=list)
    unresolved_categories: list[str] = field(default_factory=list)
    cast_failures: list[CastResult] = field(default_factory=list)
    effective_settings: EffectiveSettings | None = None
