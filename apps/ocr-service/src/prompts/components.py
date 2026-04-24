"""Composable prompt components.

Each component is a discrete concern that gets assembled by the factory.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class PromptComponents:
    """All the pieces that compose an extraction prompt."""

    base: str = ""
    requirements: str = ""
    field_rules: str = ""
    common_errors: str = ""
    examples: str = ""
    context: str = ""
    validation: str = ""
    # Raw label capture, classifier, and extra_fields handling.
    raw_labels: str = ""
    extra_fields_handling: str = ""
    classifier: str = ""
    # Alias block dynamically built from request canonical_fields.
    field_aliases: str = ""
    # Pass 2 retry additions: CoT reasoning + detected-format hints.
    chain_of_thought: str = ""
    format_hints: str = ""
