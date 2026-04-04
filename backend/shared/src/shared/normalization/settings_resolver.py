"""5-tier settings resolution: System defaults -> Org -> Detected -> Vendor -> Per-mapping.

All defaults come from the DB (format_options.is_default=TRUE), not from code.
"""

from __future__ import annotations

from shared.normalization.types import EffectiveSettings

# All settings keys that the resolver knows about
_SETTING_KEYS = (
    "currency_code",
    "date_input_format",
    "date_display_format",
    "decimal_separator",
    "thousands_separator",
)

# Keys that the LLM can detect (excludes display-only settings)
_DETECTABLE_KEYS = frozenset({
    "currency_code",
    "date_input_format",
    "decimal_separator",
    "thousands_separator",
})


class SettingsResolver:
    """Resolves effective normalization settings by merging tiers 1-4."""

    @staticmethod
    def resolve_base(
        system_defaults: dict[str, str],
        org_settings: dict[str, str] | None = None,
        detected_settings: dict[str, str] | None = None,
        vendor_settings: dict[str, str] | None = None,
    ) -> EffectiveSettings:
        """Merge tiers 1-4 into a single EffectiveSettings.

        Tier 1: system_defaults (from format_options WHERE is_default=TRUE)
        Tier 2: org_settings (org_normalization_settings WHERE vendor_name_pattern IS NULL)
        Tier 3: detected_settings (LLM-inferred per invoice — only detectable keys)
        Tier 4: vendor_settings (org_normalization_settings WHERE vendor_name_pattern = X)

        Higher tiers override lower. Empty/None values are skipped.
        date_display_format is excluded from detected tier (LLM detects input, not display).
        """
        # Start with system defaults from DB (skip missing keys — dataclass defaults apply)
        merged: dict[str, str] = {}
        for key in _SETTING_KEYS:
            val = system_defaults.get(key)
            if val is not None and val != "":
                merged[key] = val

        # Org defaults
        if org_settings:
            for key in _SETTING_KEYS:
                val = org_settings.get(key)
                if val is not None and val != "":
                    merged[key] = val

        # Detected tier: only apply detectable keys (not date_display_format)
        if detected_settings:
            for key in _DETECTABLE_KEYS:
                val = detected_settings.get(key)
                if val is not None and val != "":
                    merged[key] = val

        # Vendor tier: highest priority (human-configured)
        if vendor_settings:
            for key in _SETTING_KEYS:
                val = vendor_settings.get(key)
                if val is not None and val != "":
                    merged[key] = val

        return EffectiveSettings(**merged)

    @staticmethod
    def resolve_for_mapping(
        base: EffectiveSettings,
        cast_options: dict[str, str] | None = None,
    ) -> EffectiveSettings:
        """Apply Tier 4 (per-mapping cast_options) on top of base settings.

        Returns a new EffectiveSettings. If cast_options is empty/None,
        returns the base unchanged (zero-cost path).
        """
        if not cast_options:
            return base

        overrides: dict[str, str] = {}
        for key in _SETTING_KEYS:
            current = getattr(base, key)
            val = cast_options.get(key)
            overrides[key] = val if val is not None and val != "" else current

        return EffectiveSettings(**overrides)
