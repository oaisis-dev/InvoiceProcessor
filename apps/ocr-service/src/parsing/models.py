"""Parsing-layer data models.

Lives here (not inside a specific parser module) so parsers and engine
consumers share the same shapes without circular imports. Both the
Unstructured (fast/local) and LlamaParse (hi_res/ocr_only cloud) parsers
populate the same `ParseResult`.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class Table:
    """One detected table rendered as HTML, tagged with its 1-based page."""

    html: str
    page: int


@dataclass
class ParseResult:
    """Normalized output of every parser. `is_text_based` and `page_texts`
    drive downstream routing (multimodal vs text-only) and per-page
    segmentation analysis. Both default to empty so callers that build a
    `ParseResult` from scratch — notably `filter_parse_result` in
    segmentation — don't need to supply them.
    """

    raw_text: str
    tables: list[Table] = field(default_factory=list)
    page_count: int = 0
    elements: list[dict] = field(default_factory=list)
    # True when the source PDF had a readable text layer; False for
    # image-only / scanned PDFs. Drives the engine's multimodal-vs-text
    # decision (multimodal Gemini reads scanned PDFs visually).
    is_text_based: bool = False
    # Per-page text split. Empty when the parser didn't expose page
    # boundaries.
    page_texts: list[str] = field(default_factory=list)
