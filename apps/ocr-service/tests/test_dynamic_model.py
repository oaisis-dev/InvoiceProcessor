"""Tests for the dynamic Pydantic schema factory."""

from src.extraction.models import (
    CanonicalFieldSpec,
    build_canonical_extraction_model,
)


def _spec(field_key: str, section: str, data_type: str = "text") -> CanonicalFieldSpec:
    return CanonicalFieldSpec(
        field_key=field_key,
        display_name=field_key,
        section_type=section,  # type: ignore[arg-type]
        data_type=data_type,  # type: ignore[arg-type]
    )


class TestBuildCanonicalExtractionModel:
    def test_emits_two_top_level_blocks(self):
        Model = build_canonical_extraction_model([
            _spec("invoice_number", "header"),
        ])
        instance = Model.model_validate({})
        dumped = instance.model_dump()
        assert "raw" in dumped
        assert "canonical" in dumped

    def test_canonical_details_carries_org_field_keys(self):
        specs = [
            _spec("invoice_number", "header"),
            _spec("custom_org_field", "header"),
            _spec("description", "line_item"),
        ]
        Model = build_canonical_extraction_model(specs)
        instance = Model.model_validate({
            "raw": {"details": [], "line_items": []},
            "canonical": {
                "details": {
                    "invoice_number": "INV-1",
                    "custom_org_field": "abc",
                    "extra_fields": [],
                },
                "line_items": [
                    {"description": "Apron", "extra_fields": []},
                ],
                "document_type": "invoice",
                "is_invoice_confidence": 1.0,
            },
        })
        dumped = instance.model_dump()
        assert dumped["canonical"]["details"]["invoice_number"] == "INV-1"
        assert dumped["canonical"]["details"]["custom_org_field"] == "abc"
        assert dumped["canonical"]["line_items"][0]["description"] == "Apron"

    def test_data_type_mapping(self):
        specs = [
            _spec("total_amount", "summary", "currency_amount"),
            _spec("is_paid", "summary", "boolean"),
        ]
        Model = build_canonical_extraction_model(specs)
        instance = Model.model_validate({
            "canonical": {
                "details": {
                    "total_amount": 99.5,
                    "is_paid": True,
                    "extra_fields": [],
                },
            }
        })
        dumped = instance.model_dump()
        assert dumped["canonical"]["details"]["total_amount"] == 99.5
        assert dumped["canonical"]["details"]["is_paid"] is True
