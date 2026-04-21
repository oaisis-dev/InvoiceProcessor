"""Phase 0a + 5b — tests for _clean_schema_for_gemini handling the dynamic
canonical-fields schema (now the only schema Gemini ever sees).

Covers:
- All forbidden keys stripped (title, default, additionalProperties, $defs, $ref)
- Dynamic field_keys preserved with correct types
- Literal DocumentType enum emitted as {enum: [...], type: string}
- dict[str, Any] fields (raw.details, extra_fields) survive with
  type: object but WITHOUT additionalProperties
- Nested line_items / canonical schemas resolved inline (no $ref leaks)
"""

from __future__ import annotations

from src.extraction.engine import _clean_schema_for_gemini
from src.extraction.models import (
    CanonicalFieldSpec,
    build_canonical_extraction_model,
)


def _specs() -> list[CanonicalFieldSpec]:
    def spec(k, s, t, aliases=None):
        return CanonicalFieldSpec(
            field_key=k,
            display_name=k.replace("_", " ").title(),
            section_type=s,
            data_type=t,
            aliases=aliases or [],
        )

    return [
        spec("invoice_number", "header", "text", ["Invoice #"]),
        spec("invoice_date", "header", "date"),
        spec("vendor_name", "header", "text"),
        spec("total_amount", "summary", "currency_amount"),
        spec("is_paid", "summary", "boolean"),
        spec("description", "line_item", "text"),
        spec("quantity", "line_item", "number"),
    ]


def _walk_keys(obj: object, path: str = ""):
    """Yield every key path in a nested dict/list structure."""
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield (path, k, v)
            yield from _walk_keys(v, f"{path}.{k}")
    elif isinstance(obj, list):
        for i, item in enumerate(obj):
            yield from _walk_keys(item, f"{path}[{i}]")


def _cleaned_schema() -> dict:
    model = build_canonical_extraction_model(_specs())
    return _clean_schema_for_gemini(model.model_json_schema())


class TestForbiddenKeysStripped:
    def test_no_title_anywhere(self):
        for _path, key, _value in _walk_keys(_cleaned_schema()):
            assert key != "title", f"'title' leaked at {_path}"

    def test_no_default_anywhere(self):
        for _path, key, _value in _walk_keys(_cleaned_schema()):
            assert key != "default", f"'default' leaked at {_path}"

    def test_no_additional_properties_anywhere(self):
        for _path, key, _value in _walk_keys(_cleaned_schema()):
            assert key != "additionalProperties", (
                f"'additionalProperties' leaked at {_path}"
            )

    def test_no_defs_at_root(self):
        assert "$defs" not in _cleaned_schema()

    def test_no_ref_anywhere(self):
        for _path, key, _value in _walk_keys(_cleaned_schema()):
            assert key != "$ref", f"'$ref' leaked at {_path}"


class TestDynamicFieldsPresent:
    def test_header_summary_fields_land_in_canonical_details(self):
        schema = _cleaned_schema()
        details = schema["properties"]["canonical"]["properties"]["details"]
        assert "invoice_number" in details["properties"]
        assert "invoice_date" in details["properties"]
        assert "total_amount" in details["properties"]
        # Line-item specs do NOT appear in canonical details.
        assert "description" not in details["properties"]
        assert "quantity" not in details["properties"]

    def test_line_item_specs_land_in_line_items_canonical(self):
        schema = _cleaned_schema()
        # Line items live inside canonical.line_items[] (new two-block shape).
        line_item_props = (
            schema["properties"]["canonical"]["properties"]
            ["line_items"]["items"]["properties"]
        )
        assert "description" in line_item_props
        assert "quantity" in line_item_props
        # Header-only fields absent from line-item canonical.
        assert "invoice_number" not in line_item_props

    def test_document_type_has_enum(self):
        schema = _cleaned_schema()
        canonical = schema["properties"]["canonical"]["properties"]
        dt = canonical["document_type"]
        assert "enum" in dt
        assert "invoice" in dt["enum"]
        assert "receipt" in dt["enum"]

    def test_is_invoice_confidence_is_number(self):
        schema = _cleaned_schema()
        conf = (
            schema["properties"]["canonical"]["properties"]
            ["is_invoice_confidence"]
        )
        assert conf.get("type") == "number"

    def test_raw_details_is_array_of_label_pairs(self):
        """raw.details is a list[{label, value}] — concrete schema
        Gemini can populate. A freeform dict (`additionalProperties: true`) was
        tried first but got stripped to `{type: object}` with no properties,
        causing Gemini to return `{}` every time."""
        schema = _cleaned_schema()
        raw_details = (
            schema["properties"]["raw"]["properties"]["details"]
        )
        assert raw_details.get("type") == "array"
        item_schema = raw_details.get("items", {})
        item_props = item_schema.get("properties", {})
        assert "label" in item_props
        assert "value" in item_props

    def test_boolean_data_type_maps_to_boolean(self):
        schema = _cleaned_schema()
        is_paid = (
            schema["properties"]["canonical"]["properties"]
            ["details"]["properties"]["is_paid"]
        )
        assert is_paid.get("type") == "boolean"

    def test_number_and_currency_map_to_number(self):
        schema = _cleaned_schema()
        details_props = (
            schema["properties"]["canonical"]["properties"]
            ["details"]["properties"]
        )
        assert details_props["total_amount"].get("type") == "number"

    def test_line_items_is_array_inside_canonical_block(self):
        schema = _cleaned_schema()
        # New shape: line_items live inside the canonical block.
        li = schema["properties"]["canonical"]["properties"]["line_items"]
        assert li.get("type") == "array"

    def test_raw_line_items_is_array_of_label_pair_lists(self):
        schema = _cleaned_schema()
        raw_li = schema["properties"]["raw"]["properties"]["line_items"]
        assert raw_li.get("type") == "array"
        # Each entry is itself an array (one per line, containing label pairs).
        assert raw_li.get("items", {}).get("type") == "array"
