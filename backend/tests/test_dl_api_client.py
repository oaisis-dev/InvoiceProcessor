from api import dl_api_client


def test_token_generation(monkeypatch):
    monkeypatch.setattr(dl_api_client, "load_token", lambda: None)
    monkeypatch.setattr(dl_api_client, "fetch_new_token", lambda: "test-token-1234567890")
    token = dl_api_client.get_token()
    assert isinstance(token, str) and len(token) > 10


def test_field_validation():
    assert dl_api_client.is_valid_field("abc", str)
    assert dl_api_client.is_valid_field(123, int)
    assert dl_api_client.is_valid_field("123", int)  # convertible
    assert dl_api_client.is_valid_field("123.45", float)  # convertible
    assert not dl_api_client.is_valid_field("", str)
    assert not dl_api_client.is_valid_field(None, str)
    assert not dl_api_client.is_valid_field("abc", int)


def test_send_invoice_without_attachment(monkeypatch, sample_dl_invoice_request):
    monkeypatch.setattr(dl_api_client, "get_token", lambda: "mock-token-123456")
    monkeypatch.setattr(dl_api_client, "ACCESS_KEY", "mock-access-key")
    captured = {}

    def fake_post(url, headers=None, json=None, files=None):
        captured["url"] = url
        captured["headers"] = headers
        captured["json"] = json
        captured["files"] = files

        class DummyResponse:
            def raise_for_status(self):
                pass

        return DummyResponse()

    monkeypatch.setattr(dl_api_client.requests, "post", fake_post)

    assert dl_api_client.send_invoice(sample_dl_invoice_request) is True
    assert captured["url"] == dl_api_client.INVOICE_URL
    assert captured["json"] == sample_dl_invoice_request
    assert captured["headers"]["Authorization"] == "Bearer mock-token-123456"
