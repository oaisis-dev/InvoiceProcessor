"""Phase 0a — tests for _clean_schema_for_gemini handling the extended
InvoiceExtraction shape.

Covers:
- All forbidden keys stripped (title, default, additionalProperties, $defs, $ref)
- New fields (document_type, is_invoice_confidence, raw_labels, extra_fields) preserved
- Literal enum emitted as {enum: [...], type: string}
- dict[str, Any] fields survive with type: object but WITHOUT additionalProperties
- Nested LineItem schema resolved (no $ref leaks)
"""

from __future__ import annotations

from src.extraction.engine import _clean_schema_for_gemini
from src.extraction.models import InvoiceExtraction


def _walk_keys(obj: object, path: str = ""):
    """Yield every key path in a nested dict/list structure."""
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield (path, k, v)
            yield from _walk_keys(v, f"{path}.{k}")
    elif isinstance(obj, list):
        for i, item in enumerate(obj):
            yield from _walk_keys(item, f"{path}[{i}]")


class TestForbiddenKeysStripped:
    def _cleaned(self) -> dict:
        return _clean_schema_for_gemini(InvoiceExtraction.model_json_schema())

    def test_no_title_anywhere(self):
        schema = self._cleaned()
        for _path, key, _value in _walk_keys(schema):
            assert key != "title", f"'title' leaked at {_path}"

    def test_no_default_anywhere(self):
        schema = self._cleaned()
        for _path, key, _value in _walk_keys(schema):
            assert key != "default", f"'default' leaked at {_path}"

    def test_no_additional_properties_anywhere(self):
        schema = self._cleaned()
        for _path, key, _value in _walk_keys(schema):
            assert key != "additionalProperties", f"'additionalProperties' leaked at {_path}"

    def test_no_defs_at_root(self):
        schema = self._cleaned()
        assert "$defs" not in schema

    def test_no_ref_anywhere(self):
        schema = self._cleaned()
        for _path, key, _value in _walk_keys(schema):
            assert key != "$ref", f"'$ref' leaked at {_path}"


class TestNewFieldsPresent:
    def _cleaned(self) -> dict:
        return _clean_schema_for_gemini(InvoiceExtraction.model_json_schema())

    def test_document_type_present(self):
        schema = self._cleaned()
        props = schema["properties"]
        assert "document_type" in props

    def test_document_type_has_enum(self):
        schema = self._cleaned()
        dt = schema["properties"]["document_type"]
        assert "enum" in dt
        assert "invoice" in dt["enum"]
        assert "receipt" in dt["enum"]
        assert "purchase_order" in dt["enum"]

    def test_is_invoice_confidence_is_number(self):
        schema = self._cleaned()
        conf = schema["properties"]["is_invoice_confidence"]
        assert conf.get("type") == "number"

    def test_raw_labels_is_object(self):
        schema = self._cleaned()
        rl = schema["properties"]["raw_labels"]
        assert rl.get("type") == "object"

    def test_extra_fields_is_object(self):
        schema = self._cleaned()
        ef = schema["properties"]["extra_fields"]
        assert ef.get("type") == "object"


class TestLineItemNested:
    def _cleaned(self) -> dict:
        return _clean_schema_for_gemini(InvoiceExtraction.model_json_schema())

    def test_line_items_is_array(self):
        schema = self._cleaned()
        li = schema["properties"]["line_items"]
        assert li.get("type") == "array"

    def test_line_item_resolved_inline(self):
        """LineItem nested schema should be resolved inline, not left as $ref."""
        schema = self._cleaned()
        items = schema["properties"]["line_items"]["items"]
        # Should be an object with its own properties, not a {$ref: ...} stub.
        assert items.get("type") == "object"
        assert "properties" in items
        # Core LineItem fields + new raw_labels/extra_fields.
        assert "description" in items["properties"]
        assert "raw_labels" in items["properties"]
        assert "extra_fields" in items["properties"]
