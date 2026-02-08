from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest

from src.adapters.gcs_storage import GcsFileStorage
from src.domain.exceptions import ProviderError


class TestGcsFileStorage:
    @pytest.mark.asyncio
    async def test_download_returns_bytes(self) -> None:
        storage = GcsFileStorage(bucket_name="test-bucket")
        mock_client = MagicMock()
        mock_blob = MagicMock()
        mock_blob.download_as_bytes.return_value = b"pdf-content"
        mock_client.bucket.return_value.blob.return_value = mock_blob
        storage._client = mock_client

        result = await storage.download("invoices/test.pdf")

        assert result == b"pdf-content"
        mock_client.bucket.assert_called_with("test-bucket")
        mock_client.bucket.return_value.blob.assert_called_with("invoices/test.pdf")

    @pytest.mark.asyncio
    async def test_upload_returns_path(self) -> None:
        storage = GcsFileStorage(bucket_name="test-bucket")
        mock_client = MagicMock()
        storage._client = mock_client

        result = await storage.upload("invoices/out.pdf", b"data", "application/pdf")

        assert result == "invoices/out.pdf"
        mock_client.bucket.return_value.blob.return_value.upload_from_string.assert_called_once_with(
            b"data", content_type="application/pdf"
        )

    @pytest.mark.asyncio
    async def test_download_wraps_exception_as_provider_error(self) -> None:
        storage = GcsFileStorage(bucket_name="test-bucket")
        mock_client = MagicMock()
        mock_client.bucket.return_value.blob.return_value.download_as_bytes.side_effect = (
            RuntimeError("network error")
        )
        storage._client = mock_client

        with pytest.raises(ProviderError, match="GCS download failed"):
            await storage.download("bad/path.pdf")

    @pytest.mark.asyncio
    async def test_upload_wraps_exception_as_provider_error(self) -> None:
        storage = GcsFileStorage(bucket_name="test-bucket")
        mock_client = MagicMock()
        mock_client.bucket.return_value.blob.return_value.upload_from_string.side_effect = (
            RuntimeError("upload failed")
        )
        storage._client = mock_client

        with pytest.raises(ProviderError, match="GCS upload failed"):
            await storage.upload("bad/path.pdf", b"data", "application/pdf")
