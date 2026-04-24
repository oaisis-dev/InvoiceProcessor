"""Prompt factory — assembles composable components into final prompt strings."""

from __future__ import annotations

from src.extraction.models import CanonicalFieldSpec
from src.prompts.base import (
    CHAIN_OF_THOUGHT_INSTRUCTIONS,
    CLASSIFIER_INSTRUCTIONS,
    EXTRA_FIELDS_INSTRUCTIONS,
    INVOICE_BASE_PROMPT,
    INVOICE_COMMON_ERRORS,
    INVOICE_FEW_SHOT_EXAMPLES,
    INVOICE_FIELD_REQUIREMENTS,
    INVOICE_FIELD_RULES,
    RAW_LABELS_INSTRUCTIONS,
    SELF_CHECK_INSTRUCTIONS,
)
from src.prompts.components import PromptComponents
from src.prompts.format_detection import DocumentFormat, format_hints_for


def create_invoice_prompt(
    company_name: str | None = None,
    use_cot: bool = False,
    detected_format: DocumentFormat | None = None,
    field_specs: list[CanonicalFieldSpec] | None = None,
) -> str:
    """Build an invoice extraction prompt from composable components.

    Returns a string template with a `{text}` placeholder for the document
    content. When `field_specs` is supplied the prompt also gets an alias
    block listing each canonical field_key alongside its accepted printed
    aliases — this is what teaches Gemini to map "Total Due" → total_amount
    on a per-org basis.
    """
    components = PromptComponents(
        base=INVOICE_BASE_PROMPT,
        requirements=INVOICE_FIELD_REQUIREMENTS,
        field_rules=INVOICE_FIELD_RULES,
        common_errors=INVOICE_COMMON_ERRORS,
        examples=INVOICE_FEW_SHOT_EXAMPLES,
        raw_labels=RAW_LABELS_INSTRUCTIONS,
        extra_fields_handling=EXTRA_FIELDS_INSTRUCTIONS,
        classifier=CLASSIFIER_INSTRUCTIONS,
        field_aliases=_build_field_aliases(field_specs),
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


def _build_field_aliases(specs: list[CanonicalFieldSpec] | None) -> str:
    """Render the canonical-field-key → printed-alias mapping as a prompt block.

    Empty when the worker didn't send a spec list. Skips fields with no
    aliases (the field_key alone is already self-describing). Splits by
    section so the LLM sees header/summary aliases separate from line-item
    column aliases.
    """
    if not specs:
        return ""

    sections: dict[str, list[str]] = {"header": [], "summary": [], "line_item": []}
    for spec in specs:
        bucket = sections.get(spec.section_type)
        if bucket is None:
            continue
        if not spec.aliases:
            bucket.append(f"- {spec.field_key} ({spec.display_name})")
        else:
            joined = ", ".join(f'"{a}"' for a in spec.aliases)
            bucket.append(
                f"- {spec.field_key} ({spec.display_name}) — printed as: {joined}"
            )

    parts: list[str] = [
        "Canonical field aliases — map these printed labels to canonical field_keys:"
    ]
    if sections["header"]:
        parts.append("Header fields:\n" + "\n".join(sections["header"]))
    if sections["summary"]:
        parts.append("Summary fields:\n" + "\n".join(sections["summary"]))
    if sections["line_item"]:
        parts.append("Line-item columns:\n" + "\n".join(sections["line_item"]))
    return "\n\n".join(parts)


def _compose(c: PromptComponents) -> str:
    """Concatenate non-empty components into a single prompt template string."""
    sections = [
        c.base,
        c.requirements,
        c.field_rules,
        c.common_errors,
        c.examples,
    ]

    if c.field_aliases:
        sections.append(c.field_aliases)
    if c.raw_labels:
        sections.append(c.raw_labels)
    if c.extra_fields_handling:
        sections.append(c.extra_fields_handling)
    if c.classifier:
        sections.append(c.classifier)
    if c.chain_of_thought:
        sections.append(c.chain_of_thought)
    if c.format_hints:
        sections.append(c.format_hints)
    if c.context:
        sections.append(c.context)

    sections.append(c.validation)
    sections.append("Document text:\n{text}")

    return "\n\n".join(sections)
