import unittest
from unittest.mock import MagicMock, patch

from db.store_lineitems import store_line_items


class TestStoreLineItems(unittest.TestCase):

    # Test that store_line_items inserts items with invoice_id and returns correct count
    @patch("db.store_lineitems.db")
    def test_store_line_items_inserts_items_and_returns_count(self, mock_db):
        mock_collection = MagicMock()
        mock_db.__getitem__.return_value = mock_collection
        mock_result = MagicMock()
        mock_result.inserted_ids = ["id1", "id2"]
        mock_collection.insert_many.return_value = mock_result

        invoice_id = "inv123"
        items = [{"desc": "item1"}, {"desc": "item2"}]
        count = store_line_items(invoice_id, items)

        for item in items:
            self.assertEqual(item["invoice_id"], invoice_id)
        mock_collection.insert_many.assert_called_once_with(items)
        self.assertEqual(count, 2)

    # Test that store_line_items handles empty items list and returns 0
    @patch("db.store_lineitems.db")
    def test_store_line_items_with_empty_items(self, mock_db):
        mock_collection = MagicMock()
        mock_db.__getitem__.return_value = mock_collection
        mock_result = MagicMock()
        mock_result.inserted_ids = []
        mock_collection.insert_many.return_value = mock_result

        invoice_id = "inv123"
        items = []
        count = store_line_items(invoice_id, items)

        mock_collection.insert_many.assert_called_once_with(items)
        self.assertEqual(count, 0)


if __name__ == "__main__":
    unittest.main()
