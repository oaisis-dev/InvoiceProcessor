"""Tests for prompt factory composition."""

from src.extraction.models import CanonicalFieldSpec
from src.prompts.factory import create_invoice_prompt
from src.prompts.format_detection import DocumentFormat


def _spec(
    field_key: str,
    *,
    aliases: list[str] | None = None,
    section: str = "header",
) -> CanonicalFieldSpec:
    return CanonicalFieldSpec(
        field_key=field_key,
        display_name=field_key.replace("_", " ").title(),
        section_type=section,  # type: ignore[arg-type]
        data_type="currency_amount" if "amount" in field_key else "text",
        aliases=aliases or [],
    )


class TestPromptFactory:
    def test_basic_prompt_has_text_placeholder(self):
        prompt = create_invoice_prompt()
        assert "{text}" in prompt

    def test_company_context_injected(self):
        prompt = create_invoice_prompt(company_name="Joe's Pizza")
        assert "Joe's Pizza" in prompt
        assert "NEVER" in prompt

    def test_no_company_context_when_none(self):
        prompt = create_invoice_prompt(company_name=None)
        assert "CRITICAL CONTEXT" not in prompt

    def test_cot_included_when_enabled(self):
        prompt = create_invoice_prompt(use_cot=True)
        assert "reason through these steps" in prompt

    def test_cot_excluded_when_disabled(self):
        prompt = create_invoice_prompt(use_cot=False)
        assert "reason through these steps" not in prompt

    def test_format_hints_included(self):
        fmt = DocumentFormat(number_format="european", tax_term="vat", currency="EUR")
        prompt = create_invoice_prompt(detected_format=fmt)
        assert "European" in prompt

    def test_raw_labels_block_present(self):
        prompt = create_invoice_prompt()
        assert "raw" in prompt
        assert "canonical" in prompt

    def test_classifier_block_present(self):
        prompt = create_invoice_prompt()
        assert "document_type" in prompt
        assert "is_invoice_confidence" in prompt

    def test_field_aliases_render_when_specs_supplied(self):
        specs = [
            _spec("total_amount", aliases=["Total Due", "Amount Due"]),
            _spec("description", section="line_item"),
        ]
        prompt = create_invoice_prompt(field_specs=specs)
        assert "total_amount" in prompt
        assert "Total Due" in prompt
        assert "Line-item columns" in prompt

    def test_field_aliases_omitted_without_specs(self):
        prompt = create_invoice_prompt(field_specs=None)
        assert "Canonical field aliases" not in prompt
