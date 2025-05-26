from unittest.mock import patch, MagicMock
from invoice_parser import extract_invoice_metadata

sample_raw_text = """
INVOICE # 12345
DATE: 2025-05-01
TOTAL: $200.00
VENDOR: Sysco West Texas
"""

@patch("invoice_parser.genai.GenerativeModel")
def test_extract_invoice_metadata(mock_model):
    # Mock the Gemini API response
    mock_instance = MagicMock()
    mock_instance.generate_content.return_value.text = """
    ```json
    {
        "Invoice Information": {
            "number": "12345",
            "date": "2025-05-01",
            "total": "200.00"
        },
        "Vendor Information": {
            "name": "Sysco West Texas"
        }
    }
    ```
    """
    mock_model.return_value = mock_instance

    result = extract_invoice_metadata(sample_raw_text)

    assert result["Invoice Information"]["number"] == "12345"
    assert result["Invoice Information"]["date"] == "2025-05-01"
    assert result["Vendor Information"]["name"] == "Sysco West Texas"
