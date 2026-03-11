"""Tests for line_item_tools MCP wrappers."""

from __future__ import annotations

from dataclasses import dataclass, field
from unittest.mock import patch

import pytest


@dataclass
class FakeLineItem:
    id: str = "li-001"
    invoice_id: str = "inv-001"
    description: str = "Chicken Breast 40lb"
    quantity: float = 2.0
    unit_price: float = 45.99
    total_price: float = 91.98
    unit_of_measure: str = "CS"
    category: str | None = "COS-POULTRY"
    account_code: str | None = None
    sort_order: int = 1
    tax_amount: float | None = None
    confidence: float = 0.95
    metadata: dict = field(default_factory=dict)


class TestSaveLineItems:
    def test_upserts_and_returns_count(self, mock_db):
        with patch("src.tools.line_item_tools._repo") as mock_repo:
            mock_repo.bulk_upsert.return_value = 3
            from src.tools.line_item_tools import save_line_items
            result = save_line_items(
                invoice_id="inv-001",
                items=[
                    {"description": "Item A", "quantity": 1, "total_price": 10.0},
                    {"description": "Item B", "quantity": 2, "total_price": 20.0},
                    {"description": "Item C", "quantity": 3, "total_price": 30.0},
                ],
            )

        assert result["status"] == "ok"
        assert result["count"] == 3
        assert result["invoice_id"] == "inv-001"
        mock_repo.bulk_upsert.assert_called_once()

    def test_empty_items_list(self, mock_db):
        with patch("src.tools.line_item_tools._repo") as mock_repo:
            mock_repo.bulk_upsert.return_value = 0
            from src.tools.line_item_tools import save_line_items
            result = save_line_items(invoice_id="inv-001", items=[])

        assert result["count"] == 0


class TestHasClassifiedItems:
    def test_returns_true_when_classified(self, mock_db):
        with patch("src.tools.line_item_tools._repo") as mock_repo:
            mock_repo.has_classified_items.return_value = True
            from src.tools.line_item_tools import has_classified_items
            result = has_classified_items("inv-001")

        assert result["has_classified"] is True
        mock_repo.has_classified_items.assert_called_once_with("inv-001")

    def test_returns_false_when_not_classified(self, mock_db):
        with patch("src.tools.line_item_tools._repo") as mock_repo:
            mock_repo.has_classified_items.return_value = False
            from src.tools.line_item_tools import has_classified_items
            result = has_classified_items("inv-001")

        assert result["has_classified"] is False


class TestGetLineItems:
    def test_returns_serialized_items(self, mock_db):
        items = [FakeLineItem(id="li-001", sort_order=1), FakeLineItem(id="li-002", sort_order=2)]
        with patch("src.tools.line_item_tools._repo") as mock_repo:
            mock_repo.get_by_invoice_id.return_value = items
            from src.tools.line_item_tools import get_line_items
            result = get_line_items("inv-001")

        assert len(result) == 2
        assert result[0]["id"] == "li-001"
        assert result[1]["id"] == "li-002"
        assert isinstance(result[0], dict)

    def test_returns_empty_list_when_no_items(self, mock_db):
        with patch("src.tools.line_item_tools._repo") as mock_repo:
            mock_repo.get_by_invoice_id.return_value = []
            from src.tools.line_item_tools import get_line_items
            result = get_line_items("inv-001")

        assert result == []
