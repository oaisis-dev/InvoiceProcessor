"""Table detection and HTML extraction using PyMuPDF.

Uses ``page.find_tables()`` (available since PyMuPDF 1.23.0) to detect
tables in PDF pages and converts them to compact HTML.

HTML generation adapted from unstructured's ``common/html_table.py``:
- No whitespace padding, no newlines, no attributes
- No ``<thead>``/``<tbody>``/``<tfoot>`` — compact for LLM consumption
- HTML-escapes cell text, converts newlines to ``<br/>``
"""

from __future__ import annotations

import html
from dataclasses import dataclass, field

import fitz  # PyMuPDF

from src.utils.logging import get_logger

logger = get_logger(__name__)


@dataclass
class TableResult:
    """A single detected table with cell data and HTML representation."""

    page_number: int
    cells: list[list[str]] = field(default_factory=list)
    html: str = ""
    bbox: tuple[float, float, float, float] = (0, 0, 0, 0)


def cells_to_html(matrix: list[list[str]]) -> str:
    """Convert a row×column matrix of cell texts to compact HTML.

    Adapted from unstructured's ``htmlify_matrix_of_cell_texts()``.

    >>> cells_to_html([["A", "B"], ["C", "D"]])
    '<table><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></table>'
    """
    if not matrix:
        return ""

    trs: list[str] = []
    for row in matrix:
        if not row:
            continue
        tds: list[str] = []
        for cell_text in row:
            text = cell_text or ""
            # Escape HTML entities
            text = html.escape(text)
            # Convert newlines to <br/>
            text = "<br/>".join(text.split("\n"))
            # Normalize whitespace
            text = " ".join(text.split())
            tds.append(f"<td>{text}</td>" if text else "<td/>")
        trs.append(f"<tr>{''.join(tds)}</tr>")

    return f"<table>{''.join(trs)}</table>"


def extract_tables(pdf_bytes: bytes) -> list[TableResult]:
    """Detect and extract tables from all pages of a PDF.

    Uses PyMuPDF's ``page.find_tables()`` for rule-based table detection.
    Each detected table is converted to an HTML string.

    Returns a list of ``TableResult`` objects sorted by page order.
    """
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    results: list[TableResult] = []
    page_count = len(doc)

    try:
        for page_idx, page in enumerate(doc):
            page_num = page_idx + 1
            try:
                tables = page.find_tables()
            except Exception as exc:
                logger.warning(
                    "Table detection failed on page %d: %s", page_num, exc,
                )
                continue

            for table in tables:
                try:
                    # table.extract() returns list[list[str|None]]
                    raw_cells = table.extract()
                    # Replace None with empty string
                    cells = [
                        [cell if cell is not None else "" for cell in row]
                        for row in raw_cells
                    ]
                    table_html = cells_to_html(cells)
                    if table_html:
                        results.append(TableResult(
                            page_number=page_num,
                            cells=cells,
                            html=table_html,
                            bbox=tuple(table.bbox),  # type: ignore[arg-type]
                        ))
                except Exception as exc:
                    logger.warning(
                        "Table extraction failed on page %d: %s", page_num, exc,
                    )
    finally:
        doc.close()

    if results:
        logger.info(
            "Extracted %d table(s) from %d page(s)",
            len(results), page_count,
        )

    return results
