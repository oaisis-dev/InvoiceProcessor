from __future__ import annotations

from unittest.mock import MagicMock

from src.adapters.google_vision_ocr import GoogleVisionOcrProvider


class TestGridAlgorithm:
    """Tests for the grid-based row/column grouping algorithm."""

    def _make_word(self, x: int, y: int, text: str, confidence: float = 0.95) -> MagicMock:
        word = MagicMock()
        word.symbols = [MagicMock(text=c) for c in text]
        word.confidence = confidence

        vertices = [MagicMock(x=x, y=y)] * 4
        word.bounding_box = MagicMock(vertices=vertices)
        return word

    def _make_response(self, words: list[MagicMock]) -> MagicMock:
        paragraph = MagicMock()
        paragraph.words = words

        block = MagicMock()
        block.paragraphs = [paragraph]

        page = MagicMock()
        page.blocks = [block]

        annotation = MagicMock()
        annotation.pages = [page]

        response = MagicMock()
        response.full_text_annotation = annotation
        return response

    def test_single_row_single_column(self) -> None:
        provider = GoogleVisionOcrProvider()
        words = [
            self._make_word(10, 100, "Hello"),
            self._make_word(60, 100, "World"),
        ]
        response = self._make_response(words)

        text, confidence = provider._process_page_grid(response)

        assert "Hello" in text
        assert "World" in text
        assert confidence > 0

    def test_multiple_rows(self) -> None:
        provider = GoogleVisionOcrProvider(row_tolerance=10)
        words = [
            self._make_word(10, 100, "Row1"),
            self._make_word(10, 200, "Row2"),
        ]
        response = self._make_response(words)

        text, _ = provider._process_page_grid(response)
        lines = text.strip().split("\n")

        assert len(lines) == 2
        assert "Row1" in lines[0]
        assert "Row2" in lines[1]

    def test_column_grouping(self) -> None:
        provider = GoogleVisionOcrProvider(row_tolerance=10, col_tolerance=25)
        words = [
            self._make_word(10, 100, "Col1"),
            self._make_word(200, 100, "Col2"),
        ]
        response = self._make_response(words)

        text, _ = provider._process_page_grid(response)

        # Columns should be separated by 4-space tab
        assert "    " in text
        assert "Col1" in text
        assert "Col2" in text

    def test_words_within_tolerance_group_together(self) -> None:
        provider = GoogleVisionOcrProvider(row_tolerance=10)
        words = [
            self._make_word(10, 100, "Same"),
            self._make_word(60, 105, "Row"),  # within 10px tolerance
        ]
        response = self._make_response(words)

        text, _ = provider._process_page_grid(response)
        lines = text.strip().split("\n")

        assert len(lines) == 1
        assert "Same" in lines[0]
        assert "Row" in lines[0]

    def test_empty_response(self) -> None:
        provider = GoogleVisionOcrProvider()
        response = self._make_response([])

        text, confidence = provider._process_page_grid(response)

        assert text == ""
        assert confidence == 0.0

    def test_confidence_averaging(self) -> None:
        provider = GoogleVisionOcrProvider()
        words = [
            self._make_word(10, 100, "A", confidence=0.90),
            self._make_word(60, 100, "B", confidence=0.80),
        ]
        response = self._make_response(words)

        _, confidence = provider._process_page_grid(response)

        assert confidence == pytest.approx(0.85, abs=0.01)


# Need to import pytest for approx
import pytest
