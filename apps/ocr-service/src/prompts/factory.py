"""Prompt factory — assembles composable components into final prompt strings.

Phase 5b: the primary path is one dynamic-schema pass per invoice with a
canonical-field alias block derived from the worker-supplied `field_specs`.

Phase 6: restores the Pass 2 CoT retry hooks (`use_cot`, `detected_format`).
Callers that want Pass 1 behavior leave them defaulted; the engine sets them
on the Pass 2 retry call when Pass 1 falls below the quality threshold.
"""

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
    field_specs: list[CanonicalFieldSpec] | None = None,
    use_cot: bool = False,
    detected_format: DocumentFormat | None = None,
) -> str:
    """Build an invoice extraction prompt from composable components.

    Returns a string template with a {text} placeholder for the document content.

    `field_specs` (optional) — when provided, the prompt appends a section
    listing each canonical field with its aliases. Helps the LLM absorb the
    alias registry at extraction time (Shift A). No effect when absent.

    `use_cot` (Phase 6) — when True, appends the chain-of-thought reasoning
    instructions. Pass 2 retry fires with this on.

    `detected_format` (Phase 6) — when supplied, appends a locale hint block
    (European number format, VAT vs sales tax, etc.) derived from Pass 1's
    currency. Helps the Pass 2 retry disambiguate formats.
    """
    components = PromptComponents(
        base=INVOICE_BASE_PROMPT,
        requirements=INVOICE_FIELD_REQUIREMENTS,
        field_rules=INVOICE_FIELD_RULES,
        common_errors=INVOICE_COMMON_ERRORS,
        examples=INVOICE_FEW_SHOT_EXAMPLES,
        context=_build_context(company_name),
        validation=SELF_CHECK_INSTRUCTIONS,
        raw_labels=RAW_LABELS_INSTRUCTIONS,
        extra_fields_handling=EXTRA_FIELDS_INSTRUCTIONS,
        classifier=CLASSIFIER_INSTRUCTIONS,
        field_aliases=_build_field_aliases(field_specs),
        chain_of_thought=CHAIN_OF_THOUGHT_INSTRUCTIONS if use_cot else "",
        format_hints=format_hints_for(detected_format) if detected_format else "",
    )
    return _compose(components)


def _build_field_aliases(
    specs: list[CanonicalFieldSpec] | None,
) -> str:
    """Render the alias block for Phase 5a dynamic-schema requests.

    Empty string when no specs supplied — backward-compatible with callers
    that don't yet pass field_specs.
    """
    if not specs:
        return ""

    sections: dict[str, list[CanonicalFieldSpec]] = {
        "HEADER": [],
        "SUMMARY": [],
        "LINE_ITEM": [],
    }
    for spec in specs:
        sections[spec.section_type.upper()].append(spec)

    out: list[str] = [
        "Known canonical fields (with common label aliases):",
        "",
        "If a label on the PDF matches or closely resembles one of the aliases",
        "below, bind the value to the canonical field_key. Otherwise drop the",
        "label into extra_fields (per the earlier instructions).",
    ]
    for section_title, section_specs in sections.items():
        if not section_specs:
            continue
        out.append("")
        out.append(f"{section_title}:")
        for spec in section_specs:
            alias_list = ", ".join(f'"{a}"' for a in spec.aliases) or "(none)"
            out.append(
                f"  - {spec.field_key} ({spec.display_name}, type: {spec.data_type})"
                f" — aliases: {alias_list}"
            )
    return "\n".join(out)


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

    if c.context:
        sections.append(c.context)

    # Phase 0a — raw-labels capture, extras handling, classifier.
    if c.raw_labels:
        sections.append(c.raw_labels)
    if c.extra_fields_handling:
        sections.append(c.extra_fields_handling)
    if c.classifier:
        sections.append(c.classifier)

    # Phase 5a — field aliases (only emitted when canonical_fields supplied).
    if c.field_aliases:
        sections.append(c.field_aliases)

    # Phase 6 — Pass 2 retry additions (CoT + detected-format hints).
    if c.chain_of_thought:
        sections.append(c.chain_of_thought)
    if c.format_hints:
        sections.append(c.format_hints)

    sections.append(c.validation)
    sections.append("Document text:\n{text}")

    return "\n\n".join(sections)
