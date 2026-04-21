"""Parsing-layer data models.

Lives here (not inside a specific parser module) so parsers and engine
consumers share the same shapes without a circular or historically-tied
import. Used to live in unstructured_parser.py; Phase 4 of the OCR
robustness restore plan relocated it when Unstructured was retired.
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
    """Normalized output of every parser (PyMuPDF today; one day a scanner-
    specific parser). Adaptive fields (`is_text_based`, `page_texts`) are
    default-empty so callers that build a ParseResult from scratch — notably
    `filter_parse_result` in segmentation — don't need to supply them.
    """

    raw_text: str
    tables: list[Table] = field(default_factory=list)
    page_count: int = 0
    elements: list[dict] = field(default_factory=list)
    # Phase 1 — text-layer availability signal. True when the PDF had a
    # readable text layer during parsing; False for image-only / scanned
    # PDFs. Drives the extraction engine's multimodal-vs-text decision.
    is_text_based: bool = False
    # Phase 1 — per-page text split. Optional but used by the quality
    # scoring (Phase 5) to localize issues. Empty list when unavailable.
    page_texts: list[str] = field(default_factory=list)
