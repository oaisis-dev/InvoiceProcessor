import os
import pytest
from AI_Processing import gemini

def test_extract_invoice_metadata():
    raw_text = """
    Invoice Number: INV-10001
    Date: 2025-05-20
    Vendor: Test Vendor Co.
    Customer: ABC Restaurant
    Total: $123.45
    """
    result = gemini.extract_invoice_metadata(raw_text)
    assert isinstance(result, dict)
    assert "Invoice Information" in result
    assert "Vendor Information" in result
    assert "Customer Information" in result

def test_classify_descriptions_with_llm():
    items = [
        {"item_code": "A101", "description": "White Sugar Pack 10kg"},
        {"item_code": "B202", "description": "Chicken Breast Boneless"}
    ]
    result = gemini.classify_descriptions_with_llm(items)
    assert isinstance(result, dict)
    assert "A101" in result or "B202" in result

def test_extract_data():
    raw_text = """
    Invoice No: INV123
    Date: 2025-05-20
    Vendor: XYZ Foods
    Customer: Test Customer
    T/WT = 15
    1 2 5 LB Chicken Thigh C123 10.50 21.00
    """
    result = gemini.extract_data(raw_text)
    assert isinstance(result, dict)
    assert "Invoice Information" in result
    assert "line_items" in result
