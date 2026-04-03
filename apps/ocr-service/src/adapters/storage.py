"""Supabase Storage client — downloads PDFs for processing."""

from __future__ import annotations

import logging

from supabase import create_client

logger = logging.getLogger(__name__)


class StorageClient:
    """Thin wrapper around Supabase Storage for downloading PDF files."""

    def __init__(self, url: str, key: str, bucket: str = "") -> None:
        self._client = create_client(url, key)
        self._bucket = bucket

    def download(self, file_path: str) -> bytes:
        """Download a file from Supabase Storage and return raw bytes.

        Args:
            file_path: Path to the file within the bucket.
        """
        if not self._bucket:
            raise ValueError(f"No bucket configured for download: {file_path}")

        logger.info("Downloading %s/%s from Supabase Storage", self._bucket, file_path)
        response = self._client.storage.from_(self._bucket).download(file_path)

        return response
