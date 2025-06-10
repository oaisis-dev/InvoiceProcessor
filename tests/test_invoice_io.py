import os
import shutil
import tempfile
import unittest
import pandas as pd
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))


# Import your functions from the handling subfolder
from handling.invoice_io import write_invoice_files, save_text_to_file



class TestInvoiceIO(unittest.TestCase):

    def setUp(self):
        self.test_dir = tempfile.mkdtemp()
        self.output_excel = os.path.join(self.test_dir, "InvoiceData.xlsx")

    def tearDown(self):
        shutil.rmtree(self.test_dir)

    def test_save_text_to_file_creates_file(self):
        sample_text = "This is a sample invoice text."
        original_pdf_name = "invoice_123.pdf"
        saved_file_path = save_text_to_file(sample_text, original_pdf_name, folder=self.test_dir)

        self.assertTrue(os.path.exists(saved_file_path))

        with open(saved_file_path, "r", encoding="utf-8") as f:
            content = f.read()
        self.assertEqual(content, sample_text)

    def test_write_invoice_files_creates_excel(self):
        meta = {"number": "INV-001", "date": "2025-05-27"}
        items = [
            {"category": "Electronics", "extended_price": "100.50", "item": "Laptop"},
            {"category": "Electronics", "extended_price": "150.00", "item": "Monitor"},
            {"category": "Furniture", "extended_price": "200.00", "item": "Desk"},
        ]

        # Assuming your function accepts a full path for output file, pass full path here
        write_invoice_files(meta, items, output_excel=self.output_excel)

        self.assertTrue(os.path.exists(self.output_excel))

        xls = pd.ExcelFile(self.output_excel)
        expected_sheets = {"LineItems", "Metadata", "CategorySummary"}
        self.assertTrue(expected_sheets.issubset(set(xls.sheet_names)))

        df_items = pd.read_excel(self.output_excel, sheet_name="LineItems")
        df_meta = pd.read_excel(self.output_excel, sheet_name="Metadata")
        df_summary = pd.read_excel(self.output_excel, sheet_name="CategorySummary")

        self.assertEqual(len(df_items), len(items))
        self.assertEqual(len(df_meta), 1)
        self.assertTrue(any(df_summary["category"] == "Electronics"))
        self.assertTrue(any(df_summary["category"] == "Furniture"))


if __name__ == "__main__":
    unittest.main()
