"""Tests for ValueCaster -- 5 base_kinds, graceful failure, format detection."""

import pytest
from shared.normalization.types import EffectiveSettings
from shared.normalization.value_caster import ValueCaster


@pytest.fixture
def caster():
    return ValueCaster()


class TestTextCast:
    def test_text_passthrough(self, caster):
        result = caster.cast("hello world", "text")
        assert result.success
        assert result.parsed_value == "hello world"

    def test_empty_string(self, caster):
        result = caster.cast("", "text")
        assert result.success
        assert result.parsed_value is None


class TestNumericCast:
    def test_plain_integer(self, caster):
        result = caster.cast("42", "numeric")
        assert result.success
        assert result.parsed_value == 42.0

    def test_plain_float(self, caster):
        result = caster.cast("3.14", "numeric")
        assert result.success
        assert result.parsed_value == 3.14

    def test_us_format(self, caster):
        result = caster.cast("1,234.56", "numeric")
        assert result.success
        assert result.parsed_value == 1234.56

    def test_eu_format(self, caster):
        result = caster.cast("1.234,56", "numeric")
        assert result.success
        assert result.parsed_value == 1234.56

    def test_comma_as_decimal(self, caster):
        result = caster.cast("1234,56", "numeric")
        assert result.success
        assert result.parsed_value == 1234.56

    def test_explicit_decimal_separator(self, caster):
        settings = EffectiveSettings(decimal_separator=",", thousands_separator=".")
        result = caster.cast("1.234,56", "numeric", settings=settings)
        assert result.success
        assert result.parsed_value == 1234.56

    def test_strip_currency_symbols(self, caster):
        result = caster.cast("$1,234.56", "numeric", parse_hint={"strip_symbols": True})
        assert result.success
        assert result.parsed_value == 1234.56

    def test_invalid_numeric(self, caster):
        result = caster.cast("not-a-number", "numeric")
        assert not result.success
        assert result.error == "numeric_parse_failed"
        assert result.raw_value == "not-a-number"


class TestDateCast:
    def test_auto_us_format(self, caster):
        result = caster.cast("03/15/2026", "date")
        assert result.success
        assert result.parsed_value == "2026-03-15"

    def test_auto_iso_format(self, caster):
        result = caster.cast("2026-03-15", "date")
        assert result.success
        assert result.parsed_value == "2026-03-15"

    def test_auto_eu_dot_format(self, caster):
        result = caster.cast("15.03.2026", "date")
        assert result.success
        assert result.parsed_value == "2026-03-15"

    def test_explicit_format(self, caster):
        settings = EffectiveSettings(date_input_format="DD.MM.YYYY")
        result = caster.cast("15.03.2026", "date", settings=settings)
        assert result.success
        assert result.parsed_value == "2026-03-15"

    def test_format_mismatch_graceful(self, caster):
        settings = EffectiveSettings(date_input_format="DD.MM.YYYY")
        result = caster.cast("2026-03-15", "date", settings=settings)
        assert not result.success
        assert result.error == "date_format_mismatch"
        assert result.attempted_format == "DD.MM.YYYY"
        assert result.suggested_format == "YYYY-MM-DD"
        assert result.raw_value == "2026-03-15"

    def test_unrecognized_date(self, caster):
        result = caster.cast("not-a-date", "date")
        assert not result.success
        assert result.error == "date_format_unrecognized"


class TestBooleanCast:
    @pytest.mark.parametrize("value", ["true", "True", "yes", "1", "y", "on"])
    def test_truthy_values(self, caster, value):
        result = caster.cast(value, "boolean")
        assert result.success
        assert result.parsed_value is True

    @pytest.mark.parametrize("value", ["false", "False", "no", "0", "n", "off"])
    def test_falsy_values(self, caster, value):
        result = caster.cast(value, "boolean")
        assert result.success
        assert result.parsed_value is False

    def test_invalid_boolean(self, caster):
        result = caster.cast("maybe", "boolean")
        assert not result.success
        assert result.error == "boolean_parse_failed"


class TestJsonCast:
    def test_valid_json(self, caster):
        result = caster.cast('{"key": "value"}', "json")
        assert result.success
        assert result.parsed_value == {"key": "value"}

    def test_invalid_json(self, caster):
        result = caster.cast("not json", "json")
        assert not result.success
        assert result.error == "json_parse_failed"


class TestUnknownKind:
    def test_unknown_base_kind_passthrough(self, caster):
        result = caster.cast("hello", "unknown_kind")
        assert result.success
        assert result.parsed_value == "hello"
