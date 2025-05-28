import unittest
from unittest.mock import MagicMock, patch
import logging
from db.store_lineitems import store_line_items, store_invoice_raw_text
import os

log_dir = ".logs"
os.makedirs(log_dir, exist_ok=True)
log_path = os.path.join(log_dir, "test.log")
logging.basicConfig(
    filename=log_path,
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)

class TestStoreLineItems(unittest.TestCase):

    # Test that store_line_items inserts items with invoice_id and returns correct count
    @patch("db.store_lineitems.db")
    def test_store_line_items_inserts_items_and_returns_count(self, mock_db):
        logging.info("Testing store_line_items inserts items with invoice_id and returns correct count...")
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
        logging.info("store_line_items inserts items test passed.")

    # Test that store_line_items handles empty items list and returns 0
    @patch("db.store_lineitems.db")
    def test_store_line_items_with_empty_items(self, mock_db):
        logging.info("Testing store_line_items handles empty items list and returns 0...")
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
        logging.info("store_line_items with empty items test passed.")

    # Test that store_invoice_raw_text inserts document with metadata and returns inserted_id
    @patch("db.store_lineitems.db")
    def test_store_invoice_raw_text_inserts_doc_and_returns_id(self, mock_db):
        logging.info("Testing store_invoice_raw_text inserts document with metadata and returns inserted_id...")
        mock_collection = MagicMock()
        mock_db.__getitem__.return_value = mock_collection
        mock_result = MagicMock()
        mock_result.inserted_id = "abc123"
        mock_collection.insert_one.return_value = mock_result

        invoice_id = "inv456"
        raw_text = "This is the invoice text."
        metadata = {"source": "email", "received_at": "2024-06-01"}
        result_id = store_invoice_raw_text(invoice_id, raw_text, metadata)

        expected_doc = {
            "invoice_id": invoice_id,
            "raw_text": raw_text,
            "source": "email",
            "received_at": "2024-06-01"
        }
        mock_collection.insert_one.assert_called_once_with(expected_doc)
        self.assertEqual(result_id, "abc123")
        logging.info("store_invoice_raw_text inserts doc with metadata test passed.")

    # Test that store_invoice_raw_text works when metadata is not provided
    @patch("db.store_lineitems.db")
    def test_store_invoice_raw_text_without_metadata(self, mock_db):
        logging.info("Testing store_invoice_raw_text works when metadata is not provided...")
        mock_collection = MagicMock()
        mock_db.__getitem__.return_value = mock_collection
        mock_result = MagicMock()
        mock_result.inserted_id = "xyz789"
        mock_collection.insert_one.return_value = mock_result

        invoice_id = "inv789"
        raw_text = "Another invoice text."
        result_id = store_invoice_raw_text(invoice_id, raw_text)

        expected_doc = {
            "invoice_id": invoice_id,
            "raw_text": raw_text,
        }
        mock_collection.insert_one.assert_called_once_with(expected_doc)
        self.assertEqual(result_id, "xyz789")
        logging.info("store_invoice_raw_text without metadata test passed.")

if __name__ == "__main__":
    unittest.main()