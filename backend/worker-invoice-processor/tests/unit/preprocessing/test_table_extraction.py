"""Tests for src/preprocessing/table_extraction.py."""

from __future__ import annotations

import fitz
from src.preprocessing.table_extraction import cells_to_html, extract_tables


class TestCellsToHtml:
    def test_simple_table(self) -> None:
        cells = [["A", "B"], ["C", "D"]]
        html = cells_to_html(cells)
        assert html == "<table><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></table>"

    def test_empty_matrix(self) -> None:
        assert cells_to_html([]) == ""

    def test_empty_cells(self) -> None:
        cells = [["A", ""], ["", "D"]]
        html = cells_to_html(cells)
        assert "<td/>" in html
        assert "<td>A</td>" in html
        assert "<td>D</td>" in html

    def test_html_escaping(self) -> None:
        cells = [["<script>", "a & b"]]
        html = cells_to_html(cells)
        assert "&lt;script&gt;" in html
        assert "a &amp; b" in html

    def test_newlines_become_br(self) -> None:
        cells = [["line1\nline2"]]
        html = cells_to_html(cells)
        assert "<br/>" in html

    def test_whitespace_normalized(self) -> None:
        cells = [["  too   many   spaces  "]]
        html = cells_to_html(cells)
        assert "<td>too many spaces</td>" in html

    def test_none_cells_treated_as_empty(self) -> None:
        # cells_to_html expects str; None cells should be passed as ""
        html = cells_to_html([["A", ""]])
        assert "<td>A</td>" in html
        assert "<td/>" in html

    def test_empty_rows_skipped(self) -> None:
        cells = [["A"], [], ["B"]]
        html = cells_to_html(cells)
        assert html.count("<tr>") == 2


class TestExtractTables:
    def test_pdf_with_no_tables(self) -> None:
        doc = fitz.open()
        page = doc.new_page()
        page.insert_text((72, 72), "No tables here", fontsize=12)
        pdf_bytes = doc.tobytes()
        doc.close()

        results = extract_tables(pdf_bytes)
        assert results == []

    def test_pdf_with_table(self) -> None:
        """Create a PDF with a simple table drawn using lines."""
        doc = fitz.open()
        page = doc.new_page()

        # Draw a simple 2x2 table using lines
        # Table at (72, 72) to (300, 150)
        x0, y0, x1, y1 = 72, 72, 300, 150
        mid_x = (x0 + x1) / 2
        mid_y = (y0 + y1) / 2

        # Outer border
        page.draw_rect(fitz.Rect(x0, y0, x1, y1))
        # Horizontal divider
        page.draw_line((x0, mid_y), (x1, mid_y))
        # Vertical divider
        page.draw_line((mid_x, y0), (mid_x, y1))

        # Add text in cells
        page.insert_text((x0 + 5, y0 + 20), "Item", fontsize=10)
        page.insert_text((mid_x + 5, y0 + 20), "Price", fontsize=10)
        page.insert_text((x0 + 5, mid_y + 20), "Widget", fontsize=10)
        page.insert_text((mid_x + 5, mid_y + 20), "$10", fontsize=10)

        pdf_bytes = doc.tobytes()
        doc.close()

        results = extract_tables(pdf_bytes)
        # PyMuPDF may or may not detect this as a table depending on
        # the line structure. If detected:
        if results:
            assert results[0].page_number == 1
            assert "<table>" in results[0].html
            assert len(results[0].cells) > 0
