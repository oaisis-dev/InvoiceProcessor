"""FileStorage implementation using Google Cloud Storage.

Provides async download/upload for PDF files stored in GCS.
Used by the pipeline to fetch invoice PDFs and upload rotated versions.
"""

from __future__ import annotations

import asyncio

from google.cloud import storage  # type: ignore[attr-defined]

from src.domain.exceptions import ProviderError
from src.utils.logging import get_logger

logger = get_logger(__name__)


class GcsFileStorage:
    """Google Cloud Storage adapter implementing FileStorage protocol."""

    def __init__(self, bucket_name: str, project_id: str | None = None) -> None:
        self._bucket_name = bucket_name
        self._project_id = project_id
        self._client: storage.Client | None = None

    def _get_client(self) -> storage.Client:
        if self._client is None:
            self._client = storage.Client(project=self._project_id)
        return self._client

    async def download(self, stored_path: str) -> bytes:
        """Download a file from GCS and return its bytes."""
        try:
            return await asyncio.to_thread(self._download_sync, stored_path)
        except ProviderError:
            raise
        except Exception as exc:
            logger.error("GCS download failed for %s: %s", stored_path, exc)
            raise ProviderError(f"GCS download failed: {exc}") from exc

    async def upload(self, path: str, data: bytes, content_type: str) -> str:
        """Upload bytes to GCS and return the stored path."""
        try:
            return await asyncio.to_thread(self._upload_sync, path, data, content_type)
        except ProviderError:
            raise
        except Exception as exc:
            logger.error("GCS upload failed for %s: %s", path, exc)
            raise ProviderError(f"GCS upload failed: {exc}") from exc

    def _download_sync(self, stored_path: str) -> bytes:
        client = self._get_client()
        bucket = client.bucket(self._bucket_name)
        blob = bucket.blob(stored_path)
        data: bytes = blob.download_as_bytes()
        logger.info("Downloaded %s (%d bytes)", stored_path, len(data))
        return data

    def _upload_sync(self, path: str, data: bytes, content_type: str) -> str:
        client = self._get_client()
        bucket = client.bucket(self._bucket_name)
        blob = bucket.blob(path)
        blob.upload_from_string(data, content_type=content_type)
        logger.info("Uploaded %s (%d bytes, %s)", path, len(data), content_type)
        return path
