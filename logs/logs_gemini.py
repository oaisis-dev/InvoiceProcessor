import logging
from AI_Processing import gemini

# Setup basic logging to console
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)


def test_extract_invoice_metadata():
    logger.info("Running: test_extract_invoice_metadata")

    raw_text = """
    Invoice Number: INV-10001
    Date: 2025-05-20
    Vendor: Test Vendor Co.
    Customer: ABC Restaurant
    Total: $123.45
    """

    result = gemini.extract_invoice_metadata(raw_text)
    logger.info("Output: %s", result)

    assert isinstance(result, dict), "Result is not a dictionary"
    assert "Invoice Information" in result, "Missing 'Invoice Information'"
    assert "Vendor Information" in result, "Missing 'Vendor Information'"
    assert "Customer Information" in result, "Missing 'Customer Information'"

    logger.info("✅ test_extract_invoice_metadata passed.\n")


def test_classify_descriptions_with_llm():
    logger.info("Running: test_classify_descriptions_with_llm")

    items = [
        {"item_code": "A101", "description": "White Sugar Pack 10kg"},
        {"item_code": "B202", "description": "Chicken Breast Boneless"}
    ]

    result = gemini.classify_descriptions_with_llm(items)
    logger.info("Output: %s", result)

    assert isinstance(result, dict), "Result is not a dictionary"
    assert "A101" in result or "B202" in result, "Item codes not in result"

    logger.info("✅ test_classify_descriptions_with_llm passed.\n")


def test_extract_data():
    logger.info("Running: test_extract_data")

    raw_text = """
    Invoice No: INV123
    Date: 2025-05-20
    Vendor: XYZ Foods
    Customer: Test Customer
    T/WT = 15
    1 2 5 LB Chicken Thigh C123 10.50 21.00
    """

    result = gemini.extract_data(raw_text)
    logger.info("Output: %s", result)

    assert isinstance(result, dict), "Result is not a dictionary"
    assert "Invoice Information" in result, "Missing 'Invoice Information'"
    assert "line_items" in result, "Missing 'line_items'"

    logger.info("✅ test_extract_data passed.\n")
