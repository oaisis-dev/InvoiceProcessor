"""Tests for prompt factory composition."""

from src.prompts.factory import create_invoice_prompt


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
