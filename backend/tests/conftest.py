import json
import os
import re
import sys
import types

import pytest

os.environ.setdefault("GEMINI_API_KEY", "test")

try:
    import google.generativeai  # noqa: F401
except Exception:
    sys.modules.setdefault("google", types.ModuleType("google"))
    genai_stub = types.ModuleType("google.generativeai")

    def _noop(*_args, **_kwargs):
        return None

    genai_stub.configure = _noop
    genai_stub.GenerativeModel = _noop
    sys.modules["google.generativeai"] = genai_stub


class _StubResponse:
    def __init__(self, text: str) -> None:
        self.text = text


def _build_stub_response(prompt: str) -> str:
    if "Descriptions to classify" in prompt:
        codes = re.findall(r"^\\s*([A-Za-z0-9_-]+)\\s*:", prompt, flags=re.MULTILINE)
        if not codes:
            codes = ["A101", "B202"]
        return json.dumps({code: "COS-OTHER" for code in codes})

    payload = {
        "Invoice Information": {"number": "INV-TEST"},
        "Vendor Information": {"name": "Test Vendor"},
        "Customer Information": {"name": "Test Customer"},
        "line_items": [],
    }
    return json.dumps(payload)


class _StubModel:
    def __init__(self, *_args, **_kwargs) -> None:
        pass

    def generate_content(self, prompt: str) -> _StubResponse:
        return _StubResponse(_build_stub_response(prompt))


@pytest.fixture(autouse=True)
def stub_gemini(monkeypatch):
    import AI_Processing.gemini as gemini

    monkeypatch.setattr(gemini.genai, "GenerativeModel", _StubModel)
