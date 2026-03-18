"""Tests for SettingsResolver -- 5-tier merge behavior."""


from shared.normalization.settings_resolver import SettingsResolver
from shared.normalization.types import EffectiveSettings


class TestResolveBase:
    def test_defaults_only(self):
        result = SettingsResolver.resolve_base()
        assert result.currency_code == "USD"
        assert result.date_input_format == "auto"
        assert result.date_display_format == "YYYY-MM-DD"
        assert result.decimal_separator == "auto"
        assert result.thousands_separator == "auto"

    def test_system_overrides_defaults(self):
        result = SettingsResolver.resolve_base(
            system_settings={"currency_code": "EUR", "date_input_format": "DD.MM.YYYY"},
        )
        assert result.currency_code == "EUR"
        assert result.date_input_format == "DD.MM.YYYY"
        assert result.decimal_separator == "auto"  # unchanged

    def test_org_overrides_system(self):
        result = SettingsResolver.resolve_base(
            system_settings={"currency_code": "EUR"},
            org_settings={"currency_code": "GBP"},
        )
        assert result.currency_code == "GBP"

    def test_vendor_overrides_org(self):
        result = SettingsResolver.resolve_base(
            org_settings={"currency_code": "GBP", "decimal_separator": "."},
            vendor_settings={"currency_code": "EUR", "decimal_separator": ","},
        )
        assert result.currency_code == "EUR"
        assert result.decimal_separator == ","

    def test_full_tier_chain(self):
        """Tier 3 > Tier 2 > Tier 1 > Tier 0."""
        result = SettingsResolver.resolve_base(
            system_settings={"currency_code": "JPY", "date_input_format": "YYYY/MM/DD"},
            org_settings={"currency_code": "CAD"},
            vendor_settings={"currency_code": "EUR"},
        )
        assert result.currency_code == "EUR"  # Tier 3
        assert result.date_input_format == "YYYY/MM/DD"  # Tier 1 (no org/vendor override)

    def test_empty_values_skipped(self):
        result = SettingsResolver.resolve_base(
            org_settings={"currency_code": "", "date_input_format": "DD/MM/YYYY"},
        )
        assert result.currency_code == "USD"  # empty string skipped
        assert result.date_input_format == "DD/MM/YYYY"

    def test_none_tiers_skipped(self):
        result = SettingsResolver.resolve_base(
            system_settings=None,
            org_settings=None,
            vendor_settings=None,
        )
        assert result.currency_code == "USD"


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
