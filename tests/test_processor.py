import unittest
from unittest.mock import patch, MagicMock
import logging
import os
import services.processor as processor

log_dir = ".logs"
os.makedirs(log_dir, exist_ok=True)
log_path = os.path.join(log_dir, "test.log")
logging.basicConfig(
    filename=log_path,
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)

class TestProcessor(unittest.TestCase):

    # Test classify_items when item codes are None and categories are assigned by LLM
    @patch("services.processor.gemini.classify_descriptions_with_llm")
    def test_classify_items_with_none_code(self, mock_classify):
        logging.info("Testing classify_items with None codes...")
        items = [
            {'description': 'item1', 'code': None},
            {'description': 'item2', 'code': None}
        ]
        # Simulate classify_descriptions_with_llm returning a dict-like object
        mock_classify.return_value.items.return_value = [('cat1', 'A'), ('cat2', 'B')]
        mock_classify.return_value = MagicMock()
        mock_classify.return_value.items.return_value = ['A', 'B']

        result = processor.classify_items(items)
        self.assertIn('category', result[0])
        self.assertIn('category', result[1])
        logging.info("classify_items with None codes test passed.")

    # Test classify_items when item codes are present and categories are assigned directly
    @patch("services.processor.gemini.classify_descriptions_with_llm")
    def test_classify_items_with_codes(self, mock_classify):
        logging.info("Testing classify_items with present codes...")
        items = [
            {'description': 'item1', 'code': '123'},
            {'description': 'item2', 'code': '456'}
        ]
        mock_classify.return_value = {'123': 'catA', '456': 'catB'}
        result = processor.classify_items(items)
        self.assertEqual(result[0]['category'], 'catA')
        self.assertEqual(result[1]['category'], 'catB')
        logging.info("classify_items with present codes test passed.")

    # Test the process_invoice_file function to ensure correct data extraction, classification, and file writing.
    @patch("services.processor.file_handling.write_invoice_files")
    @patch("services.processor.classify_items")
    @patch("services.processor.gemini.extract_data")
    @patch("services.processor.gvision.extract_structured_text_with_google_vision2")
    def test_process_invoice_file(
        self, mock_extract_text, mock_extract_data, mock_classify_items, mock_write_files
    ):
        logging.info("Testing process_invoice_file for correct extraction, classification, and writing...")
        mock_extract_text.return_value = "some text"
        mock_extract_data.return_value = {
            'Invoice Information': {'inv_num': '001'},
            'Vendor Information': {'name': 'VendorX'},
            'Customer Information': {'name': 'CustomerY'},
            'line_items': [{'description': 'item', 'code': '789'}]
        }
        mock_classify_items.return_value = [{'description': 'item', 'code': '789', 'category': 'catC'}]

        processor.process_invoice_file("test.pdf", folder="invoices/tmp")
        mock_write_files.assert_called_once()
        args, kwargs = mock_write_files.call_args
        meta_arg = args[0]
        items_arg = args[1]
        self.assertIn('inv_num', meta_arg)
        self.assertIn('vendor_name', meta_arg)
        self.assertIn('customer_name', meta_arg)
        self.assertEqual(items_arg[0]['category'], 'catC')
        logging.info("process_invoice_file test passed.")

if __name__ == "__main__":
    unittest.main()