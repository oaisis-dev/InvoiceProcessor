import unittest
from unittest.mock import MagicMock, patch

import services.processor as processor


class TestProcessor(unittest.TestCase):


    # Test classify_items when item codes are None and categories are assigned by LLM
    @patch("services.processor.gemini.classify_descriptions_with_llm")
    def test_classify_items_with_none_code(self, mock_classify):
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

    # Test classify_items when item codes are present and categories are assigned directly
    @patch("services.processor.gemini.classify_descriptions_with_llm")
    def test_classify_items_with_codes(self, mock_classify):
        items = [
            {'description': 'item1', 'code': '123'},
            {'description': 'item2', 'code': '456'}
        ]
        mock_classify.return_value = {'123': 'catA', '456': 'catB'}
        result = processor.classify_items(items)
        self.assertEqual(result[0]['category'], 'catA')
        self.assertEqual(result[1]['category'], 'catB')


    # Test the process_invoice_file function to ensure correct data extraction, classification, and file writing.
    @patch("services.processor.store_line_items")
    @patch("services.processor.store_metadata")
    @patch("services.processor.file_handling.write_invoice_files")
    @patch("services.processor.classify_items")
    @patch("services.processor.gemini.extract_data")
    @patch("services.processor.gvision.extract_structured_text_with_google_vision2")
    def test_process_invoice_file(
        self,
        mock_extract_text,
        mock_extract_data,
        mock_classify_items,
        mock_write_files,
        mock_store_metadata,
        mock_store_line_items,
    ):
        mock_extract_text.return_value = "some text"
        mock_extract_data.return_value = {
            'Invoice Information': {
                'number': '001',
                'date': '2024-01-01',
                'subtotal': '10.00',
                'tax': '1.00',
                'total': '11.00',
            },
            'Vendor Information': {'name': 'VendorX', 'address': '123 Vendor St'},
            'Customer Information': {'name': 'CustomerY', 'address': '456 Customer Ave'},
            'line_items': [
                {
                    'qty': '1',
                    'size': '1',
                    'unit': 'EA',
                    'description': 'item',
                    'extended_price': '11.00',
                    'code': '789',
                }
            ]
        }
        mock_classify_items.return_value = [{'description': 'item', 'code': '789', 'category': 'catC'}]
        mock_store_metadata.return_value = "test-id"

        processor.process_invoice_file("test.pdf", folder="invoices/tmp")
        mock_write_files.assert_called_once()
        args, kwargs = mock_write_files.call_args
        meta_arg = args[0]
        items_arg = args[1]
        self.assertIn('number', meta_arg)
        self.assertIn('vendor_name', meta_arg)
        self.assertIn('customer_name', meta_arg)
        self.assertEqual(items_arg[0]['category'], 'catC')

if __name__ == "__main__":
    unittest.main()
