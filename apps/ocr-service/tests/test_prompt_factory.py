"""Tests for prompt factory composition."""

from src.prompts.factory import create_invoice_prompt
from src.prompts.format_detection import DocumentFormat


class TestPromptFactory:
    def test_basic_prompt_has_text_placeholder(self):
        prompt = create_invoice_prompt()
        # The template should contain {text} placeholder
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
