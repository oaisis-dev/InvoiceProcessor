import unittest
from unittest.mock import patch

import services.processor as processor


class TestProcessor(unittest.TestCase):

    # Test classify_items when item codes are None and categories are assigned by LLM
    @patch("services.processor.preprocessor.account_mapping", side_effect=lambda items: items)
    @patch("services.processor.gemini.classify_descriptions_with_llm")
    def test_classify_items_with_none_code(self, mock_classify, _mock_account_mapping):
        items = [
            {"description": "item1", "code": None},
            {"description": "item2", "code": None},
        ]
        mock_classify.return_value = {"row-1": "catA", "row-2": "catB"}

        result = processor.classify_items(items)
        self.assertEqual(result[0]["category"], "catA")
        self.assertEqual(result[1]["category"], "catB")

    # Test classify_items when item codes are present and categories are assigned directly
    @patch("services.processor.preprocessor.account_mapping", side_effect=lambda items: items)
    @patch("services.processor.gemini.classify_descriptions_with_llm")
    def test_classify_items_with_codes(self, mock_classify, _mock_account_mapping):
        items = [
            {"description": "item1", "code": "123"},
            {"description": "item2", "code": "456"},
        ]
        mock_classify.return_value = {"123": "catA", "456": "catB"}
        result = processor.classify_items(items)
        self.assertEqual(result[0]["category"], "catA")
        self.assertEqual(result[1]["category"], "catB")

    # Test the process_invoice_file function to ensure correct data extraction, classification, and file writing.
    @patch("services.processor.store_line_items")
    @patch("services.processor.store_metadata")
    @patch("services.processor.file_handling.write_invoice_files")
    @patch("services.processor.classify_items")
    @patch("services.processor.validate_invoice_data")
    @patch("services.processor.gemini.extract_data")
    @patch("services.processor.gvision.extract_structured_text_with_google_vision2")
    @patch("services.processor.pdf_needs_rotation")
    @patch("services.processor.auto_rotate")
    def test_process_invoice_file(
        self,
        _mock_auto_rotate,
        mock_pdf_needs_rotation,
        mock_extract_text,
        mock_extract_data,
        mock_validate_invoice_data,
        mock_classify_items,
        mock_write_files,
        mock_store_metadata,
        mock_store_line_items,
    ):
        mock_pdf_needs_rotation.return_value = False
        mock_extract_text.return_value = "some text"
        mock_validate_invoice_data.return_value = True
        mock_extract_data.return_value = {
            "Invoice Information": {
                "number": "001",
                "date": "2024-01-01",
                "subtotal": "10.00",
                "tax": "1.00",
                "total": "11.00",
            },
            "Vendor Information": {"name": "VendorX", "address": "123 Vendor St"},
            "Customer Information": {"name": "CustomerY", "address": "456 Customer Ave"},
            "line_items": [
                {
                    "qty": "1",
                    "size": "1",
                    "unit": "EA",
                    "description": "item",
                    "extended_price": "11.00",
                    "code": "789",
                }
            ],
        }
        mock_classify_items.return_value = [{"description": "item", "code": "789", "category": "catC"}]
        mock_store_metadata.return_value = "mock-invoice-id"

        result = processor.process_invoice_file("test.pdf", folder="invoices/tmp")

        self.assertTrue(result)
        mock_extract_text.assert_called_once_with("invoices/tmp/test.pdf")
        mock_write_files.assert_called_once()
        args, kwargs = mock_write_files.call_args
        meta_arg = args[0]
        items_arg = args[1]
        output_excel = args[2]
        self.assertIn("number", meta_arg)
        self.assertIn("vendor_name", meta_arg)
        self.assertIn("customer_name", meta_arg)
        self.assertEqual(items_arg[0]["category"], "catC")
        self.assertEqual(output_excel, "invoices/tmp/test.xlsx")
        self.assertEqual(kwargs, {})
        mock_store_metadata.assert_called_once()
        mock_store_line_items.assert_called_once_with("mock-invoice-id", items_arg)

if __name__ == "__main__":
    unittest.main()
