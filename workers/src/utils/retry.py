"""Shared retry + timeout utilities for external service adapters."""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from tenacity import (
    AsyncRetrying,
    before_sleep_log,
    retry_if_exception_type,
    stop_after_attempt,
    wait_exponential,
)

from src.domain.exceptions import ProviderError
from src.utils.logging import get_logger

logger = get_logger(__name__)


def adapter_retry(
    max_attempts: int = 3,
    min_wait: float = 1.0,
    max_wait: float = 10.0,
) -> AsyncRetrying:
    """Create a tenacity AsyncRetrying for adapter calls.

    Usage::

        async for attempt in adapter_retry(max_attempts=3):
            with attempt:
                result = await self._do_thing()
    """
    return AsyncRetrying(
        retry=retry_if_exception_type(ProviderError),
        stop=stop_after_attempt(max_attempts),
        wait=wait_exponential(multiplier=1, min=min_wait, max=max_wait),
        before_sleep=before_sleep_log(logger, logging.WARNING),
        reraise=True,
    )


async def with_timeout(
    coro: Any,
    timeout: float,
    operation_name: str = "operation",
) -> Any:
    """Wrap an awaitable with asyncio.wait_for, raising ProviderError on timeout."""
    try:
        return await asyncio.wait_for(coro, timeout=timeout)
    except asyncio.TimeoutError:
        raise ProviderError(f"{operation_name} timed out after {timeout}s")
