"""Tests for SettingsResolver -- 5-tier merge behavior."""


from shared.normalization.settings_resolver import SettingsResolver
from shared.normalization.types import EffectiveSettings

# Baseline system defaults (mirrors format_options seed data)
SYS_DEFAULTS = {
    "currency_code": "USD",
    "date_input_format": "auto",
    "date_display_format": "YYYY-MM-DD",
    "decimal_separator": "auto",
    "thousands_separator": "auto",
}


class TestResolveBase:
    def test_system_defaults_only(self):
        result = SettingsResolver.resolve_base(system_defaults=SYS_DEFAULTS)
        assert result.currency_code == "USD"
        assert result.date_input_format == "auto"
        assert result.date_display_format == "YYYY-MM-DD"
        assert result.decimal_separator == "auto"
        assert result.thousands_separator == "auto"

    def test_org_overrides_system(self):
        result = SettingsResolver.resolve_base(
            system_defaults=SYS_DEFAULTS,
            org_settings={"currency_code": "GBP"},
        )
        assert result.currency_code == "GBP"
        assert result.decimal_separator == "auto"  # unchanged

    def test_detected_overrides_org(self):
        result = SettingsResolver.resolve_base(
            system_defaults=SYS_DEFAULTS,
            org_settings={"currency_code": "GBP"},
            detected_settings={"currency_code": "EUR", "date_input_format": "DD.MM.YYYY"},
        )
        assert result.currency_code == "EUR"  # detected wins over org
        assert result.date_input_format == "DD.MM.YYYY"

    def test_vendor_overrides_detected(self):
        result = SettingsResolver.resolve_base(
            system_defaults=SYS_DEFAULTS,
            detected_settings={"currency_code": "EUR"},
            vendor_settings={"currency_code": "CAD"},
        )
        assert result.currency_code == "CAD"  # vendor wins over detected

    def test_detected_excludes_display_format(self):
        """date_display_format should NOT be set by detected tier."""
        result = SettingsResolver.resolve_base(
            system_defaults=SYS_DEFAULTS,
            detected_settings={"date_display_format": "DD/MM/YYYY"},
        )
        assert result.date_display_format == "YYYY-MM-DD"  # unchanged from system

    def test_full_tier_chain(self):
        """Tier 4 > Tier 3 > Tier 2 > Tier 1."""
        result = SettingsResolver.resolve_base(
            system_defaults={"currency_code": "JPY", "date_input_format": "YYYY/MM/DD",
                             "date_display_format": "YYYY-MM-DD", "decimal_separator": "auto",
                             "thousands_separator": "auto"},
            org_settings={"currency_code": "CAD"},
            detected_settings={"currency_code": "GBP", "decimal_separator": "."},
            vendor_settings={"currency_code": "EUR"},
        )
        assert result.currency_code == "EUR"  # Tier 4 (vendor)
        assert result.decimal_separator == "."  # Tier 3 (detected, no vendor override)
        assert result.date_input_format == "YYYY/MM/DD"  # Tier 1 (system, no higher override)

    def test_empty_values_skipped(self):
        result = SettingsResolver.resolve_base(
            system_defaults=SYS_DEFAULTS,
            org_settings={"currency_code": "", "date_input_format": "DD/MM/YYYY"},
        )
        assert result.currency_code == "USD"  # empty string skipped
        assert result.date_input_format == "DD/MM/YYYY"

    def test_none_tiers_skipped(self):
        result = SettingsResolver.resolve_base(
            system_defaults=SYS_DEFAULTS,
            org_settings=None,
            detected_settings=None,
            vendor_settings=None,
        )
        assert result.currency_code == "USD"

    def test_empty_system_defaults(self):
        """If system_defaults is empty, EffectiveSettings dataclass defaults apply."""
        result = SettingsResolver.resolve_base(system_defaults={})
        assert result.currency_code == "USD"  # dataclass default
        assert result.date_input_format == "auto"


class TestResolveForMapping:
    def test_no_cast_options_returns_base(self):
        base = EffectiveSettings(currency_code="EUR", date_input_format="DD.MM.YYYY")
        result = SettingsResolver.resolve_for_mapping(base, None)
        assert result is base  # same object returned

    def test_empty_cast_options_returns_base(self):
        base = EffectiveSettings(currency_code="EUR")
        result = SettingsResolver.resolve_for_mapping(base, {})
        assert result is base

    def test_cast_options_override(self):
        base = EffectiveSettings(
            currency_code="EUR",
            date_input_format="DD.MM.YYYY",
            decimal_separator=",",
        )
        result = SettingsResolver.resolve_for_mapping(
            base, {"date_input_format": "YYYY-MM-DD"}
        )
        assert result.date_input_format == "YYYY-MM-DD"  # overridden
        assert result.currency_code == "EUR"  # preserved
        assert result.decimal_separator == ","  # preserved

    def test_cast_options_empty_value_skipped(self):
        base = EffectiveSettings(currency_code="EUR")
        result = SettingsResolver.resolve_for_mapping(base, {"currency_code": ""})
        assert result.currency_code == "EUR"
