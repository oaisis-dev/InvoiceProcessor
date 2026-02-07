import api.dl_api_client
from api.dl_api_client import get_token, is_valid_field, send_invoice


def test_token_generation(monkeypatch):
    monkeypatch.setattr(api.dl_api_client, "load_token", lambda: None)
    monkeypatch.setattr(api.dl_api_client, "fetch_new_token", lambda: "test-token-1234567890")
    token = get_token()
    assert isinstance(token, str) and len(token) > 10


def test_field_validation():
    assert is_valid_field("abc", str)
    assert is_valid_field(123, int)
    assert is_valid_field("123", int)  # convertible
    assert is_valid_field("123.45", float)  # convertible
    assert not is_valid_field("", str)
    assert not is_valid_field(None, str)
    assert not is_valid_field("abc", int)


def test_send_invoice_without_attachment(monkeypatch):
    # Sample valid invoice payload
    sample_invoice = {
        "invoiceNumber": "T12345",
        "invoiceDate": "2024-05-01",
        "purchaseOrderNumber": "PO456",
        "checkNumber": "CHK789",
        "accountTransactions": [
            {
                "account": {"id": 2},
                "subAccount": {"id": 3},
                "amount": 700.00,
                "comments": "Test Line"
            }
        ],
        "vendor": {"id": 7502},
        "store": {"id": 1},
        "invoiceType": {"id": 2}
    }

    # Prevent real HTTP call by monkeypatching token and requests.post
    monkeypatch.setattr(api.dl_api_client, "get_token", lambda: "test-token-1234567890")

    def fake_post(url, headers=None, json=None, files=None):
        class DummyResponse:
            def raise_for_status(self):
                pass
        return DummyResponse()

    monkeypatch.setattr(api.dl_api_client.requests, "post", fake_post)

    assert send_invoice(sample_invoice) is True
