"""Tests for src/adapters/unstructured_parser.py.

These tests mock the unstructured library to avoid requiring it in the
test environment.
"""

from __future__ import annotations

import sys
from types import ModuleType
from unittest.mock import MagicMock, patch

import pytest

from src.domain.parsed_document import LayoutRegion


# ---------------------------------------------------------------------------
# Build fake unstructured modules so the adapter can import them at runtime.
# ---------------------------------------------------------------------------

def _make_element_class(name: str) -> type:
    """Create a simple class to stand in for an unstructured element type."""
    return type(name, (), {"category": name})


# Fake element classes
_FakeTitle = _make_element_class("Title")
_FakeTable = _make_element_class("Table")
_FakeNarrativeText = _make_element_class("NarrativeText")
_FakeHeader = _make_element_class("Header")
_FakeFooter = _make_element_class("Footer")
_FakePageBreak = _make_element_class("PageBreak")


class _FakeMetadata:
    def __init__(self, page: int, html: str | None) -> None:
        self.page_number = page
        self.text_as_html = html


def _make_mock_element(cls: type, text: str, page: int = 1, html: str | None = None) -> object:
    """Create a fake element instance that is isinstance-compatible with *cls*.

    Each call creates a unique subclass so that __str__/__bool__ are not shared
    across instances of the same base fake class.
    """
    # Unique subclass per call avoids cross-instance contamination
    subcls = type(cls.__name__, (cls,), {
        "__str__": lambda self: text,
        "__bool__": lambda self: bool(text),
    })
    el = subcls()
    el.metadata = _FakeMetadata(page, html)  # type: ignore[attr-defined]
    return el


@pytest.fixture(autouse=True)
def _patch_unstructured(monkeypatch: pytest.MonkeyPatch) -> None:
    """Inject fake unstructured modules into sys.modules."""
    elements_mod = ModuleType("unstructured.documents.elements")
    elements_mod.Title = _FakeTitle  # type: ignore[attr-defined]
    elements_mod.Table = _FakeTable  # type: ignore[attr-defined]
    elements_mod.NarrativeText = _FakeNarrativeText  # type: ignore[attr-defined]
    elements_mod.Header = _FakeHeader  # type: ignore[attr-defined]
    elements_mod.Footer = _FakeFooter  # type: ignore[attr-defined]
    elements_mod.PageBreak = _FakePageBreak  # type: ignore[attr-defined]

    partition_mod = ModuleType("unstructured.partition.pdf")
    partition_mod.partition_pdf = MagicMock(return_value=[])  # type: ignore[attr-defined]

    monkeypatch.setitem(sys.modules, "unstructured", ModuleType("unstructured"))
    monkeypatch.setitem(sys.modules, "unstructured.documents", ModuleType("unstructured.documents"))
    monkeypatch.setitem(sys.modules, "unstructured.documents.elements", elements_mod)
    monkeypatch.setitem(sys.modules, "unstructured.partition", ModuleType("unstructured.partition"))
    monkeypatch.setitem(sys.modules, "unstructured.partition.pdf", partition_mod)


def _get_partition_mock() -> MagicMock:
    """Get the mock partition_pdf function from the patched module."""
    return sys.modules["unstructured.partition.pdf"].partition_pdf  # type: ignore[union-attr]


@pytest.fixture
def parser() -> "UnstructuredDocumentParser":
    from src.adapters.unstructured_parser import UnstructuredDocumentParser

    return UnstructuredDocumentParser()


class TestUnstructuredDocumentParser:
    async def test_parse_returns_parsed_document(
        self, parser: "UnstructuredDocumentParser",
    ) -> None:
        title = _make_mock_element(_FakeTitle, "Invoice #123")
        table = _make_mock_element(
            _FakeTable, "Widget | 10 | $5.00",
            html="<table><tr><td>Widget</td><td>10</td><td>$5.00</td></tr></table>",
        )
        _get_partition_mock().return_value = [title, table]

        result = await parser.parse(b"%PDF-1.4 fake content")

        assert result.raw_text != ""
        assert result.page_count >= 1
        assert len(result.table_html) == 1
        assert "<table>" in result.table_html[0]

    async def test_parse_empty_pdf(self, parser: "UnstructuredDocumentParser") -> None:
        _get_partition_mock().return_value = []

        result = await parser.parse(b"%PDF-1.4 empty")

        assert result.raw_text == ""
        assert result.table_html == []
        assert result.page_count == 1

    async def test_parse_multipage_tracks_pages(
        self, parser: "UnstructuredDocumentParser",
    ) -> None:
        el1 = _make_mock_element(_FakeTitle, "Page 1 header", page=1)
        el2 = _make_mock_element(_FakeNarrativeText, "Page 2 content", page=2)
        _get_partition_mock().return_value = [el1, el2]

        result = await parser.parse(b"%PDF-1.4 multipage")

        assert result.page_count == 2
        assert len(result.page_texts) == 2
        assert "Page 1" in result.page_texts[0]
        assert "Page 2" in result.page_texts[1]

    async def test_table_html_extracted(self, parser: "UnstructuredDocumentParser") -> None:
        table = _make_mock_element(
            _FakeTable, "line item text",
            html="<table><tr><td>Item</td><td>$10</td></tr></table>",
        )
        _get_partition_mock().return_value = [table]

        result = await parser.parse(b"%PDF-1.4 table")

        assert len(result.table_html) == 1
        assert "<table>" in result.table_html[0]
        table_elements = [e for e in result.layout_elements if e.region == LayoutRegion.TABLE]
        assert len(table_elements) == 1

    async def test_footer_elements_classified(self, parser: "UnstructuredDocumentParser") -> None:
        title = _make_mock_element(_FakeTitle, "Header text")
        table = _make_mock_element(_FakeTable, "items", html="<table></table>")
        footer_text = _make_mock_element(_FakeNarrativeText, "Total: $100.00")
        _get_partition_mock().return_value = [title, table, footer_text]

        result = await parser.parse(b"%PDF-1.4 with footer")

        footer_elements = [e for e in result.layout_elements if e.region == LayoutRegion.FOOTER]
        assert len(footer_elements) >= 1
        assert any("Total" in e.text for e in footer_elements)

    async def test_is_text_based_detection(self, parser: "UnstructuredDocumentParser") -> None:
        # Long text → text-based
        title = _make_mock_element(_FakeTitle, "A" * 100)
        _get_partition_mock().return_value = [title]

        result = await parser.parse(b"%PDF-1.4 text-based")
        assert result.is_text_based is True

    async def test_sparse_text_not_text_based(self, parser: "UnstructuredDocumentParser") -> None:
        # Very short text → likely scanned
        title = _make_mock_element(_FakeTitle, "Hi")
        _get_partition_mock().return_value = [title]

        result = await parser.parse(b"%PDF-1.4 scanned")
        assert result.is_text_based is False
