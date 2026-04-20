"""Composable prompt components (Midday pattern).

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
    chain_of_thought: str = ""
    format_hints: str = ""
    context: str = ""
    validation: str = ""
    # Phase 0a additions.
    raw_labels: str = ""
    extra_fields_handling: str = ""
    classifier: str = ""
    # Phase 5a addition: alias block for dynamic canonical_fields requests.
    field_aliases: str = ""
