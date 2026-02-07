import pytest

from AI_Processing import gemini


@pytest.fixture
def patch_generative_model(monkeypatch):
    def _apply(response_text: str) -> None:
        class MockModel:
            def __init__(self, *_args, **_kwargs):
                pass

            def generate_content(self, *_args, **_kwargs):
                return type("Response", (), {"text": response_text})()

        monkeypatch.setattr(gemini.genai, "GenerativeModel", MockModel)

    return _apply


def test_extract_invoice_metadata(sample_invoice_raw_text, patch_generative_model):
    patch_generative_model(
        '{"Invoice Information":{"number":"INV-10001"},"Vendor Information":{"name":"Test Vendor Co."},"Customer Information":{"name":"ABC Restaurant"}}'
    )
    result = gemini.extract_invoice_metadata(sample_invoice_raw_text)
    assert isinstance(result, dict)
    assert "Invoice Information" in result
    assert "Vendor Information" in result
    assert "Customer Information" in result


def test_classify_descriptions_with_llm(patch_generative_model):
    items = [
        {"item_code": "A101", "description": "White Sugar Pack 10kg"},
        {"item_code": "B202", "description": "Chicken Breast Boneless"},
    ]
    patch_generative_model('{"A101":"COS-OTHER","B202":"COS-POULTRY"}')
    result = gemini.classify_descriptions_with_llm(items)
    assert result == {"A101": "COS-OTHER", "B202": "COS-POULTRY"}


def test_extract_data(sample_invoice_raw_text, patch_generative_model):
    patch_generative_model(
        '{"Invoice Information":{"number":"INV123","date":"2025-05-20"},"Vendor Information":{"name":"XYZ Foods"},"Customer Information":{"name":"Test Customer"},"line_items":[{"qty":1,"size":15,"unit":"LB","description":"Chicken Thigh","code":"C123","unit_price":10.5,"extended_price":21.0}]}'
    )
    result = gemini.extract_data(sample_invoice_raw_text)
    assert isinstance(result, dict)
    assert "Invoice Information" in result
    assert "line_items" in result
