from __future__ import annotations

from unittest.mock import MagicMock

from src.repositories.line_item_repo import LineItemRepository


def _make_db_mock() -> MagicMock:
    db = MagicMock()
    db.client = MagicMock()
    return db


class TestLineItemRepository:
    def test_bulk_upsert_calls_rpc(self) -> None:
        db = _make_db_mock()
        db.client.rpc.return_value.execute.return_value.data = 3

        repo = LineItemRepository(db)
        items = [
            {"sort_order": 1, "description": "Item A"},
            {"sort_order": 2, "description": "Item B"},
            {"sort_order": 3, "description": "Item C"},
        ]
        count = repo.bulk_upsert("inv-001", items)

        assert count == 3
        db.client.rpc.assert_called_once_with(
            "upsert_line_items",
            {"p_invoice_id": "inv-001", "p_items": items},
        )

    def test_bulk_upsert_handles_non_int_result(self) -> None:
        db = _make_db_mock()
        db.client.rpc.return_value.execute.return_value.data = None

        repo = LineItemRepository(db)
        count = repo.bulk_upsert("inv-001", [])

        assert count == 0

    def test_has_classified_items_true(self) -> None:
        db = _make_db_mock()
        chain = db.client.table.return_value.select.return_value
        chain.eq.return_value.not_.is_.return_value.execute.return_value.count = 5

        repo = LineItemRepository(db)
        assert repo.has_classified_items("inv-001") is True

    def test_has_classified_items_false(self) -> None:
        db = _make_db_mock()
        chain = db.client.table.return_value.select.return_value
        chain.eq.return_value.not_.is_.return_value.execute.return_value.count = 0

        repo = LineItemRepository(db)
        assert repo.has_classified_items("inv-001") is False

    def test_get_by_invoice_id_returns_models(self) -> None:
        db = _make_db_mock()
        chain = db.client.table.return_value.select.return_value
        chain.eq.return_value.order.return_value.execute.return_value.data = [
            {
                "id": "li-001",
                "invoice_id": "inv-001",
                "sort_order": 1,
                "quantity": "2.5",
                "size": "10 LB",
                "unit": "CS",
                "description": "Test Item",
                "item_code": "A001",
                "unit_price": "12.50",
                "extended_price": "25.00",
                "tax_amount": "2.06",
                "category": "COS-FOOD",
                "account": 5000,
                "sub_account": 10,
                "extra": {},
            }
        ]

        repo = LineItemRepository(db)
        items = repo.get_by_invoice_id("inv-001")

        assert len(items) == 1
        assert items[0].description == "Test Item"
        assert items[0].quantity == 2.5
        assert items[0].tax_amount == 2.06
        assert items[0].category == "COS-FOOD"

    def test_get_by_invoice_id_empty(self) -> None:
        db = _make_db_mock()
        chain = db.client.table.return_value.select.return_value
        chain.eq.return_value.order.return_value.execute.return_value.data = []

        repo = LineItemRepository(db)
        items = repo.get_by_invoice_id("inv-001")

        assert items == []
