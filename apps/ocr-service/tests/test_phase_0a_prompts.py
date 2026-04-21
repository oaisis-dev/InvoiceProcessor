"""Phase 0a — tests for prompt composition with new instructions.

Covers:
- Raw-labels instruction (points LLM at raw_extraction.details — the
  actual schema path, not the stale `raw_labels` key)
- Extra-fields instruction (non-matching labels → extra_fields)
- Classifier instruction (document_type + is_invoice_confidence)
- Math self-check removed (moved to worker)
- Existing behaviour (CoT, format hints, company context) still works
"""

from __future__ import annotations

from src.prompts.factory import create_invoice_prompt


class TestNewInstructionsPresent:
    def test_raw_labels_instruction_in_prompt(self):
        prompt = create_invoice_prompt()
        # Must reference the real schema path — old prompt said `raw_labels`
        # (not in the schema), causing Gemini to silently drop literal labels.
        assert "raw_extraction.details" in prompt
        assert "LITERAL label" in prompt

    def test_extra_fields_instruction_in_prompt(self):
        prompt = create_invoice_prompt()
        assert "extra_fields" in prompt
        assert "Driver Name" in prompt  # example label cited in instructions

    def test_classifier_instruction_in_prompt(self):
        prompt = create_invoice_prompt()
        assert "document_type" in prompt
        assert "is_invoice_confidence" in prompt
        # Document types should be enumerated
        assert "receipt" in prompt
        assert "purchase_order" in prompt


class TestMathSelfCheckRemoved:
    """Math self-check lines (subtotal+tax=total, tax 0-25%) moved to the
    worker's Normalize step. The prompt must NOT ask the LLM to validate math."""

    def test_no_subtotal_plus_tax_check(self):
        prompt = create_invoice_prompt()
        assert "total_amount >= subtotal" not in prompt
        assert "subtotal + tax" not in prompt

    def test_no_tax_reasonableness_check(self):
        prompt = create_invoice_prompt()
        assert "tax_amount is reasonable" not in prompt
        assert "typically 0-25%" not in prompt


class TestDateAndAmountCanonicalisationKept:
    """Shift D: OCR keeps date/amount canonicalisation rules because it has
    full-PDF context that the worker doesn't."""

    def test_date_canonicalisation_rule_present(self):
        prompt = create_invoice_prompt()
        assert "YYYY-MM-DD" in prompt

    def test_amount_canonicalisation_rule_present(self):
        prompt = create_invoice_prompt()
        assert "without currency symbols" in prompt
        # Locale-aware amount parsing (US vs EU) stays.
        assert "US format" in prompt or "European format" in prompt


class TestExistingBehaviourPreserved:
    def test_company_context_still_works(self):
        prompt = create_invoice_prompt(company_name="Joe's Pizza")
        assert "Joe's Pizza" in prompt

    def test_text_placeholder_present(self):
        prompt = create_invoice_prompt()
        assert "{text}" in prompt
