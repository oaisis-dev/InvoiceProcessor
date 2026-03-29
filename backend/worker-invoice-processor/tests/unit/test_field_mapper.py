"""Tests for FieldMapper -- 4 match modes, priority, vendor-specific."""

from dataclasses import dataclass, field
from typing import Any

from shared.normalization.field_mapper import FieldMapper


@dataclass
class MockField:
    id: str
    field_key: str
    section_type: str = "line_item"
    is_active: bool = True


@dataclass
class MockMapping:
    id: str
    canonical_field_id: str
    section_type: str
    match_mode: str
    match_value: str
    vendor_name_pattern: str | None = None
    priority: int = 0
    is_active: bool = True
    is_ignored: bool = False
    cast_options: dict[str, Any] = field(default_factory=dict)


class TestExactMatch:
    def test_exact_case_insensitive(self):
        fields = [MockField(id="f1", field_key="quantity")]
        mappings = [MockMapping(id="m1", canonical_field_id="f1",
                                section_type="line_item", match_mode="exact", match_value="Qty")]
        mapper = FieldMapper(mappings, fields)
        result = mapper.map_label("qty", "line_item")
        assert result.status == "matched"
        assert result.canonical_field_key == "quantity"

    def test_exact_no_match(self):
        fields = [MockField(id="f1", field_key="quantity")]
        mappings = [MockMapping(id="m1", canonical_field_id="f1",
                                section_type="line_item", match_mode="exact", match_value="Qty")]
        mapper = FieldMapper(mappings, fields)
        result = mapper.map_label("quantity_value", "line_item")
        assert result.status == "unresolved"


class TestNormalizedExactMatch:
    def test_strips_accents_and_whitespace(self):
        fields = [MockField(id="f1", field_key="description")]
        mappings = [MockMapping(id="m1", canonical_field_id="f1",
                                section_type="line_item", match_mode="normalized_exact",
                                match_value="product name")]
        mapper = FieldMapper(mappings, fields)
        result = mapper.map_label("  Product   Name  ", "line_item")
        assert result.status == "matched"


class TestContainsMatch:
    def test_substring_match(self):
        fields = [MockField(id="f1", field_key="description")]
        mappings = [MockMapping(id="m1", canonical_field_id="f1",
                                section_type="line_item", match_mode="contains",
                                match_value="desc")]
        mapper = FieldMapper(mappings, fields)
        result = mapper.map_label("item_description", "line_item")
        assert result.status == "matched"


class TestRegexMatch:
    def test_regex_pattern(self):
        fields = [MockField(id="f1", field_key="unit_price")]
        mappings = [MockMapping(id="m1", canonical_field_id="f1",
                                section_type="line_item", match_mode="regex",
                                match_value=r"unit[\s_]*price")]
        mapper = FieldMapper(mappings, fields)
        result = mapper.map_label("Unit Price", "line_item")
        assert result.status == "matched"

    def test_invalid_regex_no_crash(self):
        fields = [MockField(id="f1", field_key="x")]
        mappings = [MockMapping(id="m1", canonical_field_id="f1",
                                section_type="line_item", match_mode="regex",
                                match_value="[invalid")]
        mapper = FieldMapper(mappings, fields)
        result = mapper.map_label("anything", "line_item")
        assert result.status == "unresolved"


class TestPriority:
    def test_higher_priority_wins(self):
        fields = [
            MockField(id="f1", field_key="item_code"),
            MockField(id="f2", field_key="description"),
        ]
        mappings = [
            MockMapping(id="m1", canonical_field_id="f2",
                        section_type="line_item", match_mode="exact",
                        match_value="code", priority=0),
            MockMapping(id="m2", canonical_field_id="f1",
                        section_type="line_item", match_mode="exact",
                        match_value="code", priority=10),
        ]
        mapper = FieldMapper(mappings, fields)
        result = mapper.map_label("code", "line_item")
        assert result.canonical_field_key == "item_code"
        assert result.mapping_id == "m2"


class TestVendorSpecific:
    def test_vendor_pattern_matches(self):
        fields = [MockField(id="f1", field_key="unit_price")]
        mappings = [MockMapping(id="m1", canonical_field_id="f1",
                                section_type="line_item", match_mode="exact",
                                match_value="preis",
                                vendor_name_pattern="Metro%")]
        mapper = FieldMapper(mappings, fields)
        result = mapper.map_label("preis", "line_item", vendor_name="Metro AG")
        assert result.status == "matched"

    def test_vendor_pattern_no_match_different_vendor(self):
        fields = [MockField(id="f1", field_key="unit_price")]
        mappings = [MockMapping(id="m1", canonical_field_id="f1",
                                section_type="line_item", match_mode="exact",
                                match_value="preis",
                                vendor_name_pattern="Metro%")]
        mapper = FieldMapper(mappings, fields)
        result = mapper.map_label("preis", "line_item", vendor_name="Sysco")
        assert result.status == "unresolved"

    def test_vendor_pattern_skipped_when_no_vendor(self):
        fields = [MockField(id="f1", field_key="unit_price")]
        mappings = [MockMapping(id="m1", canonical_field_id="f1",
                                section_type="line_item", match_mode="exact",
                                match_value="price",
                                vendor_name_pattern="Metro%")]
        mapper = FieldMapper(mappings, fields)
        result = mapper.map_label("price", "line_item", vendor_name=None)
        assert result.status == "unresolved"


class TestExcluded:
    def test_ignored_mapping(self):
        fields = [MockField(id="f1", field_key="x")]
        mappings = [MockMapping(id="m1", canonical_field_id="f1",
                                section_type="line_item", match_mode="exact",
                                match_value="internal_id", is_ignored=True)]
        mapper = FieldMapper(mappings, fields)
        result = mapper.map_label("internal_id", "line_item")
        assert result.status == "excluded"


class TestSectionFilter:
    def test_section_mismatch_skipped(self):
        fields = [MockField(id="f1", field_key="invoice_number", section_type="header")]
        mappings = [MockMapping(id="m1", canonical_field_id="f1",
                                section_type="header", match_mode="exact",
                                match_value="inv_num")]
        mapper = FieldMapper(mappings, fields)
        result = mapper.map_label("inv_num", "line_item")  # wrong section
        assert result.status == "unresolved"


class TestCastOptions:
    def test_cast_options_returned(self):
        fields = [MockField(id="f1", field_key="invoice_date")]
        mappings = [MockMapping(id="m1", canonical_field_id="f1",
                                section_type="header", match_mode="exact",
                                match_value="Lieferdatum",
                                cast_options={"date_input_format": "DD.MM.YYYY"})]
        mapper = FieldMapper(mappings, fields)
        result = mapper.map_label("Lieferdatum", "header")
        assert result.status == "matched"
        assert result.cast_options == {"date_input_format": "DD.MM.YYYY"}
