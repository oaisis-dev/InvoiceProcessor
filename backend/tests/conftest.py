import copy

import pytest


@pytest.fixture
def sample_invoice_raw_text() -> str:
    return """Invoice No: INV123
Date: 2025-05-20
Vendor: XYZ Foods
Customer: Test Customer
T/WT = 15
1 2 5 LB Chicken Thigh C123 10.50 21.00
"""


@pytest.fixture
def sample_invoice_payload() -> dict:
    return {
        "Invoice Information": {
            "number": "INV123",
            "date": "2025-05-20",
            "subtotal": 21.0,
            "tax": 0.0,
            "total": 21.0,
        },
        "Vendor Information": {"name": "XYZ Foods", "address": "123 Vendor St"},
        "Customer Information": {"name": "Test Customer", "address": "456 Customer Ave"},
        "line_items": [
            {
                "description": "Chicken Thigh",
                "code": "C123",
                "qty": 2,
                "size": 15,
                "unit": "LB",
                "unit_price": 10.5,
                "extended_price": 21.0,
            }
        ],
    }


@pytest.fixture
def deterministic_account_mapping() -> dict:
    return {"catA": {"account": 100, "subAccount": 10}, "catB": {"account": 200, "subAccount": 20}}


@pytest.fixture
def sample_dl_invoice_request() -> dict:
    return {
        "invoiceNumber": "T12345",
        "invoiceDate": "2024-05-01",
        "purchaseOrderNumber": "PO456",
        "checkNumber": "CHK789",
        "accountTransactions": [
            {
                "account": {"id": 2},
                "subAccount": {"id": 3},
                "amount": 700.00,
                "comments": "Test Line",
            }
        ],
        "vendor": {"id": 7502},
        "store": {"id": 1},
        "invoiceType": {"id": 2},
    }


@pytest.fixture
def deep_copied_invoice_payload(sample_invoice_payload) -> dict:
    return copy.deepcopy(sample_invoice_payload)
