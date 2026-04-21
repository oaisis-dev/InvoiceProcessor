"""Phase 5a — dynamic canonical-field schema primitives.

Covers:
- `CanonicalFieldSpec` parsing + `ExtractionRequest.canonical_fields` optional.
- `build_canonical_extraction_model()` factory produces a Pydantic class with
  per-data-type Python typing + extra='allow' + section grouping.
- Prompt factory emits an alias block only when `field_specs` provided;
  backward-compatible for callers that don't pass specs.
"""

from __future__ import annotations

from pydantic import ValidationError
from src.extraction.models import (
    CanonicalFieldSpec,
    ExtractionRequest,
    build_canonical_extraction_model,
)
from src.prompts.factory import create_invoice_prompt

# ---------------------------------------------------------------------------
# CanonicalFieldSpec parsing
# ---------------------------------------------------------------------------


class TestCanonicalFieldSpec:
    def test_parses_valid_spec(self):
        spec = CanonicalFieldSpec(
            field_key="driver_name",
            display_name="Driver Name",
            section_type="header",
            data_type="text",
            aliases=["Driver Name", "Driver"],
        )
        assert spec.field_key == "driver_name"
        assert spec.section_type == "header"
        assert spec.aliases == ["Driver Name", "Driver"]

    def test_aliases_default_to_empty_list(self):
        spec = CanonicalFieldSpec(
            field_key="x",
            display_name="X",
            section_type="header",
            data_type="text",
        )
        assert spec.aliases == []

    def test_rejects_invalid_section_type(self):
        try:
            CanonicalFieldSpec(
                field_key="x",
                display_name="X",
                section_type="bogus",  # type: ignore[arg-type]
                data_type="text",
            )
        except ValidationError:
            return
        raise AssertionError("Expected ValidationError for invalid section_type")

    def test_rejects_invalid_data_type(self):
        try:
            CanonicalFieldSpec(
                field_key="x",
                display_name="X",
                section_type="header",
                data_type="float_ish",  # type: ignore[arg-type]
            )
        except ValidationError:
            return
        raise AssertionError("Expected ValidationError for invalid data_type")


# ---------------------------------------------------------------------------
# ExtractionRequest.canonical_fields — optional, no effect yet in engine
# ---------------------------------------------------------------------------


class TestExtractionRequestCanonicalFields:
    def test_defaults_to_none(self):
        req = ExtractionRequest(file_path="invoices/test.pdf")
        assert req.canonical_fields is None

    def test_accepts_spec_list(self):
        req = ExtractionRequest(
            file_path="invoices/test.pdf",
            canonical_fields=[
                CanonicalFieldSpec(
                    field_key="invoice_number",
                    display_name="Invoice Number",
                    section_type="header",
                    data_type="text",
                    aliases=["Invoice #", "Bill No."],
                ),
            ],
        )
        assert req.canonical_fields is not None
        assert len(req.canonical_fields) == 1
        assert req.canonical_fields[0].field_key == "invoice_number"


# ---------------------------------------------------------------------------
# build_canonical_extraction_model — per data_type, section grouping
# ---------------------------------------------------------------------------


def _spec(field_key: str, section_type: str, data_type: str, aliases=None) -> CanonicalFieldSpec:
    return CanonicalFieldSpec(
        field_key=field_key,
        display_name=field_key.replace("_", " ").title(),
        section_type=section_type,  # type: ignore[arg-type]
        data_type=data_type,  # type: ignore[arg-type]
        aliases=aliases or [],
    )


class TestDynamicModelFactory:
    def test_text_field_becomes_optional_str(self):
        Model = build_canonical_extraction_model([_spec("vendor_name", "header", "text")])
        instance = Model(
            canonical={"details": {"vendor_name": "Acme"}},
        )
        assert instance.canonical.details.vendor_name == "Acme"
        # Null default works.
        instance2 = Model(canonical={"details": {}})
        assert instance2.canonical.details.vendor_name is None

    def test_date_field_becomes_iso_string(self):
        Model = build_canonical_extraction_model([_spec("invoice_date", "header", "date")])
        instance = Model(
            canonical={"details": {"invoice_date": "2026-06-15"}},
        )
        assert instance.canonical.details.invoice_date == "2026-06-15"

    def test_currency_amount_becomes_float(self):
        Model = build_canonical_extraction_model(
            [_spec("total_amount", "summary", "currency_amount")]
        )
        instance = Model(
            canonical={"details": {"total_amount": 1247.50}},
        )
        assert instance.canonical.details.total_amount == 1247.50
        assert isinstance(instance.canonical.details.total_amount, float)

    def test_number_becomes_float(self):
        Model = build_canonical_extraction_model([_spec("quantity", "line_item", "number")])
        # quantity is a line-item field → lives inside canonical.line_items[i].
        instance = Model(
            canonical={"line_items": [{"quantity": 12}]},
        )
        assert len(instance.canonical.line_items) == 1
        assert instance.canonical.line_items[0].quantity == 12.0

    def test_boolean_becomes_bool(self):
        Model = build_canonical_extraction_model(
            [_spec("is_paid", "summary", "boolean")]
        )
        instance = Model(canonical={"details": {"is_paid": True}})
        assert instance.canonical.details.is_paid is True

    def test_unknown_data_type_rejected_at_spec_time(self):
        """Pydantic's Literal validator on CanonicalFieldSpec.data_type catches
        invalid types at spec construction — before the factory runs. The
        factory's internal ValueError is defensive cover for raw-dict callers."""
        try:
            CanonicalFieldSpec(
                field_key="x",
                display_name="X",
                section_type="header",
                data_type="geography",  # type: ignore[arg-type]
            )
        except ValidationError:
            return
        raise AssertionError("Expected ValidationError for unsupported data_type")

    def test_header_and_summary_merge_into_details(self):
        Model = build_canonical_extraction_model([
            _spec("invoice_number", "header", "text"),
            _spec("total_amount", "summary", "currency_amount"),
        ])
        instance = Model(
            canonical={
                "details": {"invoice_number": "INV-1", "total_amount": 100.0},
            },
        )
        assert instance.canonical.details.invoice_number == "INV-1"
        assert instance.canonical.details.total_amount == 100.0

    def test_line_item_specs_go_to_line_items_model(self):
        Model = build_canonical_extraction_model([
            _spec("invoice_number", "header", "text"),
            _spec("description", "line_item", "text"),
            _spec("unit_price", "line_item", "currency_amount"),
        ])
        instance = Model(
            raw={
                "details": [],
                # Per-line raw labels are a list of {label, value} pairs per
                # line on the dynamic model — concrete schema Gemini can
                # populate. main.py folds each list to dict for storage.
                "line_items": [
                    [{"label": "Product", "value": "Widget"}],
                ],
            },
            canonical={
                "details": {"invoice_number": "INV-1"},
                "line_items": [{"description": "Widget", "unit_price": 5.00}],
            },
        )
        assert instance.raw.line_items[0][0].label == "Product"
        assert instance.raw.line_items[0][0].value == "Widget"
        canonical_line = instance.canonical.line_items[0]
        assert canonical_line.description == "Widget"
        assert canonical_line.unit_price == 5.00

    def test_extra_fields_allowed_on_details(self):
        """Dynamic model accepts extra_fields as a list of {label, value} pairs
        — the Gemini-friendly shape. main.py folds to dict before the worker
        sees it."""
        Model = build_canonical_extraction_model([_spec("vendor_name", "header", "text")])
        instance = Model(
            canonical={
                "details": {
                    "vendor_name": "Acme",
                    "extra_fields": [
                        {"label": "Driver Name", "value": "John D."},
                    ],
                },
            },
        )
        extras = instance.canonical.details.extra_fields
        assert len(extras) == 1
        assert extras[0].label == "Driver Name"
        assert extras[0].value == "John D."

    def test_document_type_defaults_to_invoice(self):
        Model = build_canonical_extraction_model([])
        instance = Model()
        assert instance.canonical.document_type == "invoice"
        assert instance.canonical.is_invoice_confidence == 1.0

    def test_model_config_allows_extras_on_details(self):
        """Org-added canonical fields not in the spec list should still slot in
        via Pydantic's extra='allow'."""
        Model = build_canonical_extraction_model([_spec("vendor_name", "header", "text")])
        instance = Model(
            canonical={
                "details": {"vendor_name": "Acme", "surprise_field": "value"},
            },
        )
        dumped = instance.canonical.details.model_dump()
        assert dumped["surprise_field"] == "value"

    def test_raw_captures_literal_header_labels(self):
        """Top-level raw.details holds literal PDF labels for the
        header+summary region, as a list of {label, value} pairs on the
        dynamic model (per Phase 0a contract — list shape avoids Gemini's
        freeform-object structured-output limitation)."""
        Model = build_canonical_extraction_model([_spec("vendor_name", "header", "text")])
        instance = Model(
            raw={"details": [
                {"label": "Vendor", "value": "Acme Restaurant"},
                {"label": "Invoice #", "value": "INV-1"},
            ]},
            canonical={"details": {"vendor_name": "Acme Restaurant"}},
        )
        labels = {entry.label: entry.value for entry in instance.raw.details}
        assert labels == {"Vendor": "Acme Restaurant", "Invoice #": "INV-1"}

    def test_full_per_invoice_result_shape_ingests(self):
        """One combined parse: raw + canonical + line_items
        all populated at once, matching what the LLM will emit in one response."""
        Model = build_canonical_extraction_model([
            _spec("invoice_number", "header", "text"),
            _spec("total_amount", "summary", "currency_amount"),
            _spec("description", "line_item", "text"),
        ])
        instance = Model(
            raw={
                "details": [
                    {"label": "Invoice #", "value": "INV-1"},
                    {"label": "Total", "value": "$100.00"},
                ],
                "line_items": [
                    [{"label": "Product", "value": "Widget"}],
                ],
            },
            canonical={
                "details": {"invoice_number": "INV-1", "total_amount": 100.0},
                "line_items": [{"description": "Widget"}],
                "document_type": "invoice",
                "is_invoice_confidence": 0.95,
            },
        )
        header_labels = {e.label: e.value for e in instance.raw.details}
        assert header_labels["Invoice #"] == "INV-1"
        assert instance.canonical.details.invoice_number == "INV-1"
        assert instance.canonical.document_type == "invoice"
        assert instance.canonical.line_items[0].description == "Widget"


# ---------------------------------------------------------------------------
# Prompt factory — alias block rendering
# ---------------------------------------------------------------------------


class TestPromptAliasBlock:
    def test_no_specs_produces_no_alias_section(self):
        prompt = create_invoice_prompt()
        assert "Known canonical fields (with common label aliases)" not in prompt

    def test_specs_produce_alias_section(self):
        prompt = create_invoice_prompt(
            field_specs=[
                _spec("invoice_number", "header", "text", ["Invoice #", "Bill No."]),
                _spec("total_amount", "summary", "currency_amount", ["Total", "Grand Total"]),
            ]
        )
        assert "Known canonical fields (with common label aliases)" in prompt
        assert "HEADER:" in prompt
        assert "SUMMARY:" in prompt
        assert "invoice_number" in prompt
        assert '"Invoice #"' in prompt
        assert '"Grand Total"' in prompt

    def test_alias_section_groups_by_section_type(self):
        prompt = create_invoice_prompt(
            field_specs=[
                _spec("invoice_number", "header", "text"),
                _spec("description", "line_item", "text"),
                _spec("total_amount", "summary", "currency_amount"),
            ]
        )
        # Each section present.
        assert "HEADER:" in prompt
        assert "SUMMARY:" in prompt
        assert "LINE_ITEM:" in prompt

    def test_empty_aliases_render_as_none(self):
        prompt = create_invoice_prompt(
            field_specs=[_spec("custom_field", "header", "text", [])]
        )
        # "aliases: (none)" should appear for the fieldless spec.
        assert "aliases: (none)" in prompt

    def test_existing_prompt_sections_still_render_with_specs(self):
        prompt = create_invoice_prompt(
            company_name="Joe's Pizza",
            field_specs=[_spec("vendor_name", "header", "text", ["Vendor"])],
        )
        assert "Joe's Pizza" in prompt
        assert "{text}" in prompt
        # Raw-label block present — points at the real schema path.
        assert "raw.details" in prompt
