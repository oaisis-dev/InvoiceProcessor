from __future__ import annotations

from src.vendors.sysco import SyscoParser, _validate_pack_size, _validate_quantity


class TestValidateQuantity:
    def test_valid_integer(self) -> None:
        assert _validate_quantity("5") == 5

    def test_valid_with_whitespace(self) -> None:
        assert _validate_quantity("  12  ") == 12

    def test_invalid_returns_na(self) -> None:
        assert _validate_quantity("abc") == "N/A"


class TestValidatePackSize:
    def test_numeric_two_digits(self) -> None:
        assert _validate_pack_size("65") == ("6", "5")

    def test_decimal(self) -> None:
        assert _validate_pack_size("619.6") == ("6", "19.6")

    def test_alpha_numeric(self) -> None:
        assert _validate_pack_size("ONLY18") == ("ONLY", "18")

    def test_invalid_returns_na(self) -> None:
        assert _validate_pack_size("") == ("N/A", "N/A")


class TestSyscoParser:
    SAMPLE_LINE = (
        " D    1SCS   65 LB  SYS CLS HONEY PURE CLOVER GR A TSC JU PF4102"
        "  4361432 113.73          113.73"
    )

    def test_parses_single_line(self) -> None:
        parser = SyscoParser()
        items = parser.parse(self.SAMPLE_LINE)

        assert len(items) == 1
        item = items[0]
        assert item["unit"] == "LB"
        assert item["item_code"] == "4361432"
        assert item["unit_price"] == "113.73"
        assert item["extended_price"] == "113.73"

    def test_parses_multiple_lines(self) -> None:
        text = (
            " D    1SCS   65 LB  ITEM ONE  1001 10.00          10.00\n"
            " F    2 CS   13 GAL ITEM TWO  2002 20.00          40.00\n"
        )
        parser = SyscoParser()
        items = parser.parse(text)

        assert len(items) == 2

    def test_t_wt_override(self) -> None:
        text = (
            " D    1SCS   65 LB  SOME ITEM  1001 10.00          10.00\n"
            "                    T/WT= 42.5\n"
        )
        parser = SyscoParser()
        items = parser.parse(text)

        assert len(items) == 1
        assert items[0]["size"] == "42.5"

    def test_empty_text(self) -> None:
        parser = SyscoParser()
        assert parser.parse("") == []

    def test_no_matching_lines(self) -> None:
        parser = SyscoParser()
        assert parser.parse("This is not an invoice line") == []
