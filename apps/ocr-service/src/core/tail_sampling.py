"""Tail sampling — decide whether to keep or drop a request's logs after completion."""

from __future__ import annotations

import random

from src.core.request_context import RequestContext


class TailSampler:
    """Evaluates completed requests against sampling rules.

    Rules (evaluated in order, first match wins):
    1. Always keep errors (5xx, exceptions)
    2. Always keep slow requests (above p99 threshold)
    3. Always keep VIP / internal test users
    4. Randomly sample the rest at base_rate
    """

    def __init__(
        self,
        slow_threshold_ms: int = 10000,
        vip_user_ids: set[str] | None = None,
        base_rate: float = 0.05,
    ) -> None:
        self.slow_threshold_ms = slow_threshold_ms
        self.vip_user_ids = vip_user_ids or set()
        self.base_rate = base_rate

    def should_keep(self, ctx: RequestContext) -> bool:
        # Rule 1: Always keep errors
        if ctx.error is not None:
            return True
        if ctx.status_code is not None and ctx.status_code >= 500:
            return True

        # Rule 2: Always keep slow requests
        if ctx.duration_ms is not None and ctx.duration_ms > self.slow_threshold_ms:
            return True

        # Rule 3: Always keep VIP users
        if ctx.user_id and ctx.user_id in self.vip_user_ids:
            return True

        # Rule 4: Random sample the rest
        return random.random() < self.base_rate
