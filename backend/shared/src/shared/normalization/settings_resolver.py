"""5-tier settings resolution: App defaults -> System -> Org -> Vendor -> Per-mapping."""

from __future__ import annotations

from shared.normalization.types import EffectiveSettings, NormalizationDefaults

_DEFAULTS = NormalizationDefaults()

# All settings keys that the resolver knows about
_SETTING_KEYS = (
    "currency_code",
    "date_input_format",
    "date_display_format",
    "decimal_separator",
    "thousands_separator",
)


class SettingsResolver:
    """Resolves effective normalization settings by merging tiers 0-3."""

    @staticmethod
    def resolve_base(
        system_settings: dict[str, str] | None = None,
        org_settings: dict[str, str] | None = None,
        vendor_settings: dict[str, str] | None = None,
    ) -> EffectiveSettings:
        """Merge tiers 0-3 into a single EffectiveSettings.

        Tier 0: NormalizationDefaults (code)
        Tier 1: system_settings (from system_normalization_settings)
        Tier 2: org_settings (org_normalization_settings WHERE vendor_name_pattern IS NULL)
        Tier 3: vendor_settings (org_normalization_settings WHERE vendor_name_pattern = X)

        Higher tiers override lower. Empty/None values are skipped.
        """
        merged: dict[str, str] = {}
        for key in _SETTING_KEYS:
            merged[key] = getattr(_DEFAULTS, key)

        for tier in (system_settings, org_settings, vendor_settings):
            if not tier:
                continue
            for key in _SETTING_KEYS:
                val = tier.get(key)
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
