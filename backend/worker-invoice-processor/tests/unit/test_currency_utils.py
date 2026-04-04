"""Tests for src.utils.currency — currency-aware amount parsing."""

from __future__ import annotations

import pytest
from src.utils.currency import (
    CurrencyParseResult,
    _normalize_number,
    _strip_currency,
    parse_amount,
    parse_amount_or_zero,
    parse_currency,
)


class TestStripCurrency:
    """Tests for _strip_currency helper."""

    def test_dollar_prefix(self) -> None:
        assert _strip_currency("$28.40") == ("28.40", "USD", "$")

    def test_euro_prefix(self) -> None:
        assert _strip_currency("€1.234,56") == ("1.234,56", "EUR", "€")

    def test_pound_prefix(self) -> None:
        assert _strip_currency("£100.00") == ("100.00", "GBP", "£")

    def test_yen_prefix(self) -> None:
        assert _strip_currency("¥5000") == ("5000", "JPY", "¥")

    def test_rupee_prefix(self) -> None:
        assert _strip_currency("₹1,234.56") == ("1,234.56", "INR", "₹")

    def test_euro_suffix(self) -> None:
        assert _strip_currency("1.234,56€") == ("1.234,56", "EUR", "€")

    def test_iso_code_prefix(self) -> None:
        assert _strip_currency("EUR 1234.56") == ("1234.56", "EUR", None)

    def test_iso_code_suffix(self) -> None:
        assert _strip_currency("1234.56 USD") == ("1234.56", "USD", None)

    def test_no_currency(self) -> None:
        assert _strip_currency("1234.56") == ("1234.56", None, None)

    def test_whitespace_stripped(self) -> None:
        assert _strip_currency("  $ 28.40  ") == ("28.40", "USD", "$")


class TestNormalizeNumber:
    """Tests for _normalize_number decimal separator detection."""

    def test_us_format_with_commas(self) -> None:
        assert _normalize_number("1,234.56") == 1234.56

    def test_eu_format_with_dots(self) -> None:
        assert _normalize_number("1.234,56") == 1234.56

    def test_plain_integer(self) -> None:
        assert _normalize_number("1234") == 1234.0

    def test_plain_decimal(self) -> None:
        assert _normalize_number("12.34") == 12.34

    def test_comma_thousands_only(self) -> None:
        """1,234 — comma groups of 3 → thousands separator."""
        assert _normalize_number("1,234") == 1234.0

    def test_comma_thousands_large(self) -> None:
        """1,234,567 — multiple comma groups of 3 → thousands."""
        assert _normalize_number("1,234,567") == 1234567.0

    def test_comma_as_decimal(self) -> None:
        """1234,56 — not a group of 3 → comma is decimal."""
        assert _normalize_number("1234,56") == 1234.56

    def test_eu_large_number(self) -> None:
        assert _normalize_number("12.345.678,90") == 12345678.90

    def test_us_large_number(self) -> None:
        assert _normalize_number("12,345,678.90") == 12345678.90

    def test_negative_number(self) -> None:
        assert _normalize_number("-28.40") == -28.40

    def test_no_separators(self) -> None:
        assert _normalize_number("5000") == 5000.0

    def test_nbsp_thousands_separator(self) -> None:
        """Non-breaking space used as thousands separator (French locale)."""
        assert _normalize_number("1\u00a0234,56") == 1234.56


class TestParseAmount:
    """Tests for parse_amount — drop-in for _coerce_price."""

    def test_none_returns_none(self) -> None:
        assert parse_amount(None) is None

    def test_float_passthrough(self) -> None:
        assert parse_amount(28.40) == 28.40

    def test_int_becomes_float(self) -> None:
        assert parse_amount(28) == 28.0

    def test_string_number(self) -> None:
        assert parse_amount("28.40") == 28.40

    def test_dollar_sign_stripped(self) -> None:
        assert parse_amount("$28.40") == 28.40

    def test_euro_sign_stripped(self) -> None:
        assert parse_amount("€28,40") == 28.40

    def test_pound_sign_stripped(self) -> None:
        assert parse_amount("£1,234.56") == 1234.56

    def test_yen_sign_stripped(self) -> None:
        assert parse_amount("¥5000") == 5000.0

    def test_rupee_sign_stripped(self) -> None:
        assert parse_amount("₹1,234.56") == 1234.56

    def test_us_commas_stripped(self) -> None:
        assert parse_amount("1,234.56") == 1234.56

    def test_eu_format(self) -> None:
        assert parse_amount("1.234,56") == 1234.56

    def test_unparseable_returns_none(self) -> None:
        assert parse_amount("N/A") is None

    def test_empty_string_returns_none(self) -> None:
        assert parse_amount("") is None

    def test_iso_prefix(self) -> None:
        assert parse_amount("EUR 1234.56") == 1234.56


class TestParseAmountOrZero:
    """Tests for parse_amount_or_zero — drop-in for ValidateStep._parse_currency."""

    def test_none_returns_zero(self) -> None:
        assert parse_amount_or_zero(None) == 0.0

    def test_unparseable_returns_zero(self) -> None:
        assert parse_amount_or_zero("N/A") == 0.0

    def test_valid_returns_float(self) -> None:
        assert parse_amount_or_zero("$7.99") == 7.99

    def test_eu_format(self) -> None:
        assert parse_amount_or_zero("€7,99") == 7.99

    def test_float_passthrough(self) -> None:
        assert parse_amount_or_zero(7.99) == 7.99


class TestParseCurrency:
    """Tests for parse_currency — returns amount + detected currency code."""

    def test_none_returns_none(self) -> None:
        assert parse_currency(None) is None

    def test_empty_string_returns_none(self) -> None:
        assert parse_currency("") is None

    def test_float_returns_no_currency(self) -> None:
        result = parse_currency(28.40)
        assert result == CurrencyParseResult(amount=28.40, currency=None)

    def test_dollar_amount(self) -> None:
        result = parse_currency("$1,234.56")
        assert result == CurrencyParseResult(amount=1234.56, currency="USD", symbol="$")

    def test_euro_amount(self) -> None:
        result = parse_currency("€1.234,56")
        assert result == CurrencyParseResult(amount=1234.56, currency="EUR", symbol="€")

    def test_pound_amount(self) -> None:
        result = parse_currency("£100.00")
        assert result == CurrencyParseResult(amount=100.0, currency="GBP", symbol="£")

    def test_iso_code_prefix(self) -> None:
        result = parse_currency("EUR 1234.56")
        assert result == CurrencyParseResult(amount=1234.56, currency="EUR")

    def test_iso_code_suffix(self) -> None:
        result = parse_currency("1234.56 USD")
        assert result == CurrencyParseResult(amount=1234.56, currency="USD")

    def test_no_currency_detected(self) -> None:
        result = parse_currency("1234.56")
        assert result == CurrencyParseResult(amount=1234.56, currency=None)

    def test_unparseable_returns_none(self) -> None:
        assert parse_currency("N/A") is None

    @pytest.mark.parametrize(
        "input_val, expected_amount, expected_currency",
        [
            ("$100.00", 100.0, "USD"),
            ("€100,00", 100.0, "EUR"),
            ("£100.00", 100.0, "GBP"),
            ("¥10000", 10000.0, "JPY"),
            ("₹1,00,000.00", 100000.0, "INR"),  # Indian grouping — works via comma stripping
        ],
    )
    def test_multi_currency_parametrized(
        self,
        input_val: str,
        expected_amount: float | None,
        expected_currency: str | None,
    ) -> None:
        result = parse_currency(input_val)
        assert result is not None
        assert result.amount == pytest.approx(expected_amount)
        assert result.currency == expected_currency
