"""Domain types for pre-processed document structure (from unstructured)."""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import StrEnum


class LayoutRegion(StrEnum):
    """Semantic region of a document element."""

    HEADER = "header"
    TABLE = "table"
    FOOTER = "footer"
    OTHER = "other"


@dataclass
class LayoutElement:
    """A typed region detected in the document layout."""

    region: LayoutRegion
    text: str
    page_number: int = 1
    html: str | None = None  # Only set for TABLE elements


@dataclass
class ParsedDocument:
    """Result of pre-processing a PDF through the document parser.

    Contains both raw text (for DB storage / backward compatibility) and
    structured layout information (for enriching LLM prompts).
    """

    raw_text: str
    table_html: list[str] = field(default_factory=list)
    layout_elements: list[LayoutElement] = field(default_factory=list)
    is_text_based: bool = True
    page_count: int = 1
    page_texts: list[str] = field(default_factory=list)
    confidence: float = 0.0  # OCR confidence (0.0 if text-based)
    page_confidences: list[float] = field(default_factory=list)
