"""Text extraction with layout-based element classification.

Adapted from unstructured's pdfminer-based text extraction and
element classification heuristics (partition/text_type.py).

Uses PyMuPDF's ``page.get_text("dict")`` for text blocks with bounding
boxes, then classifies each block as title, narrative, or other based
on simple heuristics proven effective for invoices.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import fitz  # PyMuPDF

from src.domain.parsed_document import LayoutElement, LayoutRegion
from src.utils.logging import get_logger

logger = get_logger(__name__)

# Heuristics adapted from unstructured/partition/text_type.py
_TITLE_MAX_WORDS = 12
_TITLE_MIN_ALPHA_RATIO = 0.5
_SENTENCE_MIN_WORDS = 5


def _is_possible_title(text: str) -> bool:
    """Check if text looks like a title/heading.

    Adapted from unstructured's ``is_possible_title()``:
    - Short (≤ 12 words)
    - Contains some alpha characters
    - Not a full sentence (no trailing period with 5+ words)
    """
    stripped = text.strip()
    if not stripped:
        return False

    words = stripped.split()
    if len(words) > _TITLE_MAX_WORDS:
        return False

    # Must have some alpha characters
    alpha_chars = sum(1 for c in stripped if c.isalpha())
    if len(stripped) > 0 and alpha_chars / len(stripped) < _TITLE_MIN_ALPHA_RATIO:
        return False

    # If it ends with a period and has many words, it's a sentence not a title
    if stripped.endswith(".") and len(words) >= _SENTENCE_MIN_WORDS:
        return False

    return True


@dataclass
class TextBlock:
    """A text block extracted from a PDF page with position info."""

    text: str
    bbox: tuple[float, float, float, float]  # (x0, y0, x1, y1)
    page_number: int
    is_title: bool = False


@dataclass
class PageLayout:
    """Extracted text blocks for a single page with classification."""

    page_number: int
    blocks: list[TextBlock] = field(default_factory=list)
    raw_text: str = ""


def extract_text_with_layout(pdf_bytes: bytes) -> list[PageLayout]:
    """Extract text blocks with bounding boxes and classify them.

    Uses PyMuPDF's ``page.get_text("dict")`` which returns text organized
    as blocks → lines → spans with bounding box coordinates.

    Each block is classified as a potential title or regular text based
    on heuristics adapted from unstructured.
    """
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    pages: list[PageLayout] = []

    try:
        for page_idx, page in enumerate(doc):
            page_num = page_idx + 1
            page_dict = page.get_text("dict")
            blocks: list[TextBlock] = []
            text_parts: list[str] = []

            for block in page_dict.get("blocks", []):
                # Skip image blocks
                if block.get("type") != 0:
                    continue

                # Concatenate all text in this block
                block_text_parts: list[str] = []
                for line in block.get("lines", []):
                    line_text = "".join(
                        span.get("text", "") for span in line.get("spans", [])
                    )
                    if line_text.strip():
                        block_text_parts.append(line_text.strip())

                block_text = "\n".join(block_text_parts)
                if not block_text.strip():
                    continue

                bbox = block.get("bbox", (0, 0, 0, 0))
                is_title = _is_possible_title(block_text)

                blocks.append(TextBlock(
                    text=block_text,
                    bbox=tuple(bbox),  # type: ignore[arg-type]
                    page_number=page_num,
                    is_title=is_title,
                ))
                text_parts.append(block_text)

            pages.append(PageLayout(
                page_number=page_num,
                blocks=blocks,
                raw_text="\n".join(text_parts),
            ))
    finally:
        doc.close()

    return pages


def classify_layout_regions(
    pages: list[PageLayout],
    table_bboxes_by_page: dict[int, list[tuple[float, float, float, float]]],
) -> list[LayoutElement]:
    """Classify text blocks into header/table/footer regions.

    Uses the position of detected tables as anchors:
    - Text blocks above the first table on a page → HEADER
    - Text blocks within a table bbox → TABLE (though these are usually
      extracted separately by table_extraction)
    - Text blocks below the last table on a page → FOOTER
    - Text blocks on pages with no tables → HEADER (common for page 1)

    Args:
        pages: Text blocks with positions from ``extract_text_with_layout``.
        table_bboxes_by_page: Table bounding boxes keyed by page number.
    """
    elements: list[LayoutElement] = []

    for page in pages:
        page_tables = table_bboxes_by_page.get(page.page_number, [])

        if not page_tables:
            # No tables on this page — classify by title heuristic
            for block in page.blocks:
                region = LayoutRegion.HEADER if block.is_title else LayoutRegion.OTHER
                elements.append(LayoutElement(
                    region=region,
                    text=block.text,
                    page_number=block.page_number,
                ))
            continue

        # Find the top of the first table and bottom of the last table
        first_table_top = min(bbox[1] for bbox in page_tables)
        last_table_bottom = max(bbox[3] for bbox in page_tables)

        for block in page.blocks:
            block_y_center = (block.bbox[1] + block.bbox[3]) / 2

            if block_y_center < first_table_top:
                elements.append(LayoutElement(
                    region=LayoutRegion.HEADER,
                    text=block.text,
                    page_number=block.page_number,
                ))
            elif block_y_center > last_table_bottom:
                elements.append(LayoutElement(
                    region=LayoutRegion.FOOTER,
                    text=block.text,
                    page_number=block.page_number,
                ))
            else:
                # Within table region — skip (table extraction handles this)
                elements.append(LayoutElement(
                    region=LayoutRegion.TABLE,
                    text=block.text,
                    page_number=block.page_number,
                ))

    return elements
