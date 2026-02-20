"""Tests for src/utils/retry — adapter_retry and with_timeout helpers."""

from __future__ import annotations

import asyncio

import pytest
from src.domain.exceptions import ExtractionError, ProviderError
from src.utils.retry import adapter_retry, with_timeout


class TestWithTimeout:
    @pytest.mark.asyncio
    async def test_returns_result_when_fast(self) -> None:
        async def quick() -> str:
            return "done"

        result = await with_timeout(quick(), timeout=5.0, operation_name="test")
        assert result == "done"

    @pytest.mark.asyncio
    async def test_raises_provider_error_on_timeout(self) -> None:
        async def slow() -> str:
            await asyncio.sleep(10)
            return "never"

        with pytest.raises(ProviderError, match="timed out after 0.05s"):
            await with_timeout(slow(), timeout=0.05, operation_name="slow op")

    @pytest.mark.asyncio
    async def test_includes_operation_name_in_error(self) -> None:
        async def slow() -> None:
            await asyncio.sleep(10)

        with pytest.raises(ProviderError, match="Vision OCR"):
            await with_timeout(slow(), timeout=0.05, operation_name="Vision OCR")

    @pytest.mark.asyncio
    async def test_propagates_non_timeout_errors(self) -> None:
        async def failing() -> None:
            raise ValueError("bad input")

        with pytest.raises(ValueError, match="bad input"):
            await with_timeout(failing(), timeout=5.0)


class TestAdapterRetry:
    @pytest.mark.asyncio
    async def test_succeeds_on_first_attempt(self) -> None:
        call_count = 0

        async for attempt in adapter_retry(max_attempts=3, min_wait=0.01, max_wait=0.01):
            with attempt:
                call_count += 1

        assert call_count == 1

    @pytest.mark.asyncio
    async def test_retries_on_provider_error(self) -> None:
        call_count = 0

        async for attempt in adapter_retry(max_attempts=3, min_wait=0.01, max_wait=0.01):
            with attempt:
                call_count += 1
                if call_count < 3:
                    raise ProviderError("transient failure")

        assert call_count == 3

    @pytest.mark.asyncio
    async def test_raises_after_max_attempts(self) -> None:
        call_count = 0

        with pytest.raises(ProviderError, match="always fails"):
            async for attempt in adapter_retry(max_attempts=2, min_wait=0.01, max_wait=0.01):
                with attempt:
                    call_count += 1
                    raise ProviderError("always fails")

        assert call_count == 2

    @pytest.mark.asyncio
    async def test_does_not_retry_non_provider_error(self) -> None:
        """ExtractionError (not a ProviderError) should NOT be retried."""
        call_count = 0

        with pytest.raises(ExtractionError):
            async for attempt in adapter_retry(max_attempts=3, min_wait=0.01, max_wait=0.01):
                with attempt:
                    call_count += 1
                    raise ExtractionError("parse failure")

        assert call_count == 1  # no retry
