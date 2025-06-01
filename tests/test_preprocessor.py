from preprocessor import validate_invoice_data

def test_validate_invoice_data_success():
    meta = {
        "invoice number": "12345",
        "invoice date": "2024-01-01",
        "total amt": "598.24",
        "sub total": "580.00",
        "tax": "10.00",
        "miscillenoes charges": "8.24",
        "vendor name": "Sysco",
        "vendor address": "123 Vendor St",
        "customer name": "ABC Inc",
        "customer address": "456 Customer Ave"
    }

    items = [
        {
            "description": "Honey Pure Clover",
            "quantity number": "1",
            "units": "CS",
            "size": "65",
            "line item total price": "113.73"
        }
    ]

    assert validate_invoice_data(meta, items) == True
