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
    context: str = ""
    validation: str = ""
    # Phase 0a additions.
    raw_labels: str = ""
    extra_fields_handling: str = ""
    classifier: str = ""
    # Phase 5a addition: alias block for dynamic canonical_fields requests.
    field_aliases: str = ""
    # Phase 6 — Pass 2 retry additions: CoT reasoning + detected-format hints.
    chain_of_thought: str = ""
    format_hints: str = ""
