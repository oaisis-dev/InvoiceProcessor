from Vendor_Processing.preprocessor import validate_invoice_data


def test_validate_invoice_data_success():
    invoice_data = {
        "Invoice Information": {
            "number": "12345",
            "date": "2024-01-01",
            "subtotal": "580.00",
            "tax": "10.00",
            "total": "598.24",
        },
        "Vendor Information": {"name": "Sysco", "address": "123 Vendor St"},
        "Customer Information": {"name": "ABC Inc", "address": "456 Customer Ave"},
        "line_items": [
            {
                "qty": "1",
                "size": "65",
                "unit": "CS",
                "description": "Honey Pure Clover",
                "extended_price": "113.73",
            }
        ],
    }
    assert validate_invoice_data(invoice_data) is True
