"""Prompt factory — assembles composable components into final prompt strings."""

from __future__ import annotations

from src.prompts.base import (
    CHAIN_OF_THOUGHT_INSTRUCTIONS,
    INVOICE_BASE_PROMPT,
    INVOICE_COMMON_ERRORS,
    INVOICE_FIELD_REQUIREMENTS,
    INVOICE_FIELD_RULES,
    INVOICE_FEW_SHOT_EXAMPLES,
    SELF_CHECK_INSTRUCTIONS,
)
from src.prompts.components import PromptComponents
from src.prompts.format_detection import DocumentFormat, format_hints_for


def create_invoice_prompt(
    company_name: str | None = None,
    use_cot: bool = False,
    detected_format: DocumentFormat | None = None,
) -> str:
    """Build an invoice extraction prompt from composable components.

    Returns a string template with a {text} placeholder for the document content.
    """
    components = PromptComponents(
        base=INVOICE_BASE_PROMPT,
        requirements=INVOICE_FIELD_REQUIREMENTS,
        field_rules=INVOICE_FIELD_RULES,
        common_errors=INVOICE_COMMON_ERRORS,
        examples=INVOICE_FEW_SHOT_EXAMPLES,
        chain_of_thought=CHAIN_OF_THOUGHT_INSTRUCTIONS if use_cot else "",
        format_hints=format_hints_for(detected_format) if detected_format else "",
        context=_build_context(company_name),
        validation=SELF_CHECK_INSTRUCTIONS,
    )
    return _compose(components)


def _build_context(company_name: str | None) -> str:
    if not company_name:
        return ""
    return (
        f"CRITICAL CONTEXT: Your company (the customer receiving this invoice) is "
        f"'{company_name}'. NEVER set vendor_name to '{company_name}' — "
        f"the vendor is the OTHER company on the invoice."
    )


def _compose(c: PromptComponents) -> str:
    """Concatenate non-empty components into a single prompt template string."""
    sections = [
        c.base,
        c.requirements,
        c.field_rules,
        c.common_errors,
        c.examples,
    ]

    if c.chain_of_thought:
        sections.append(c.chain_of_thought)
    if c.format_hints:
        sections.append(c.format_hints)
    if c.context:
        sections.append(c.context)

    sections.append(c.validation)
    sections.append("Document text:\n{text}")

    return "\n\n".join(sections)
