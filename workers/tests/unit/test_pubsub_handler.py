from __future__ import annotations

import base64
import json
from unittest.mock import AsyncMock, MagicMock

import httpx
import pytest

from src.domain.exceptions import PermanentError, ProviderError


def _make_envelope(payload: dict) -> dict:
    """Create a Pub/Sub push envelope."""
    data = base64.b64encode(json.dumps(payload).encode()).decode()
    return {"message": {"data": data, "messageId": "test-msg-id"}}


@pytest.fixture
def mock_pipeline() -> MagicMock:
    pipeline = MagicMock()
    pipeline.process = AsyncMock()
    return pipeline


@pytest.fixture
def client(mock_pipeline: MagicMock) -> httpx.AsyncClient:
    from src.main import app

    app.state.pipeline = mock_pipeline
    transport = httpx.ASGITransport(app=app)  # type: ignore[arg-type]
    return httpx.AsyncClient(transport=transport, base_url="http://test")


class TestProcessEndpoint:
    @pytest.mark.asyncio
    async def test_health_endpoint(self, client: httpx.AsyncClient) -> None:
        response = await client.get("/health")
        assert response.status_code == 200
        assert response.json() == {"status": "ok"}

    @pytest.mark.asyncio
    async def test_process_valid_message(
        self, client: httpx.AsyncClient, mock_pipeline: MagicMock
    ) -> None:
        envelope = _make_envelope({
            "invoice_id": "inv-001",
            "org_id": "org-001",
            "attempt": 1,
        })

        response = await client.post("/process", json=envelope)

        assert response.status_code == 200
        mock_pipeline.process.assert_called_once_with("inv-001", "org-001", 1)

    @pytest.mark.asyncio
    async def test_process_missing_data(self, client: httpx.AsyncClient) -> None:
        response = await client.post("/process", json={"message": {}})
        assert response.status_code == 200

    @pytest.mark.asyncio
    async def test_process_missing_invoice_id(
        self, client: httpx.AsyncClient, mock_pipeline: MagicMock
    ) -> None:
        envelope = _make_envelope({"org_id": "org-001"})

        response = await client.post("/process", json=envelope)

        assert response.status_code == 200
        mock_pipeline.process.assert_not_called()

    @pytest.mark.asyncio
    async def test_process_retryable_error_returns_500(
        self, client: httpx.AsyncClient, mock_pipeline: MagicMock
    ) -> None:
        mock_pipeline.process = AsyncMock(
            side_effect=ProviderError("API timeout")
        )
        envelope = _make_envelope({
            "invoice_id": "inv-001",
            "org_id": "org-001",
        })

        response = await client.post("/process", json=envelope)

        assert response.status_code == 500

    @pytest.mark.asyncio
    async def test_process_permanent_error_returns_200(
        self, client: httpx.AsyncClient, mock_pipeline: MagicMock
    ) -> None:
        mock_pipeline.process = AsyncMock(
            side_effect=PermanentError("Invoice not found")
        )
        envelope = _make_envelope({
            "invoice_id": "inv-001",
            "org_id": "org-001",
        })

        response = await client.post("/process", json=envelope)

        assert response.status_code == 200

    @pytest.mark.asyncio
    async def test_process_unexpected_error_returns_200(
        self, client: httpx.AsyncClient, mock_pipeline: MagicMock
    ) -> None:
        mock_pipeline.process = AsyncMock(
            side_effect=RuntimeError("Unexpected")
        )
        envelope = _make_envelope({
            "invoice_id": "inv-001",
            "org_id": "org-001",
        })

        response = await client.post("/process", json=envelope)

        assert response.status_code == 200
