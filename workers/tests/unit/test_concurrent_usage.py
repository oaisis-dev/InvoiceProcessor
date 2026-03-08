"""Concurrent usage count tests for demo limit enforcement.

Validates that the usage counter increments are atomic and race-condition-free.
This is the highest-severity defect risk in OAI-81 — these tests must pass
before sub-task 1 (OAI-89) code ships.

Test matrix (from test plan Section 7.4):
    CC-1: 20 concurrent uploads, org at count=0  → 10 pass, 10 fail, final=10
    CC-2: 20 concurrent uploads, org at count=8  → 2 pass, 18 fail, final=10
    CC-3: 20 concurrent exports, org at count=0  → 10 pass, 10 fail, final=10
    CC-4: Mixed uploads + exports concurrently   → each capped at 10 independently
    CC-5: Paid org, 20 concurrent uploads         → all 20 pass (no limit)
    CC-6: Single upload after exactly 10          → blocked
"""
from __future__ import annotations

import asyncio
import logging

import pytest

from tests.conftest_billing import (
    DEMO_EXPORT_LIMIT,
    DEMO_INVOICE_LIMIT,
    AtomicUsageCounter,
)

logger = logging.getLogger("sandman.test_concurrent_usage")


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


async def _attempt_increment(counter: AtomicUsageCounter) -> bool:
    """Simulate a single upload/export attempt against the counter."""
    success, _count = await counter.try_increment()
    return success


async def _run_concurrent_attempts(
    counter: AtomicUsageCounter,
    num_attempts: int,
) -> list[bool]:
    """Fire num_attempts concurrent increment attempts; return results."""
    tasks = [_attempt_increment(counter) for _ in range(num_attempts)]
    return await asyncio.gather(*tasks)


# ---------------------------------------------------------------------------
# CC-1: 20 concurrent uploads, org at count=0
# ---------------------------------------------------------------------------


class TestConcurrentInvoiceUploads:
    """Concurrent invoice upload limit enforcement."""

    @pytest.mark.asyncio
    async def test_cc1_twenty_concurrent_uploads_from_zero(self) -> None:
        """CC-1: 20 concurrent uploads, count=0 → exactly 10 pass, 10 fail."""
        counter = AtomicUsageCounter(initial=0, limit=DEMO_INVOICE_LIMIT)
        results = await _run_concurrent_attempts(counter, 20)

        successes = sum(1 for r in results if r)
        failures = sum(1 for r in results if not r)

        assert successes == 10, f"Expected 10 successes, got {successes}"
        assert failures == 10, f"Expected 10 failures, got {failures}"
        assert counter.count == 10, f"Final count must be 10, got {counter.count}"

    @pytest.mark.asyncio
    async def test_cc2_twenty_concurrent_uploads_from_eight(self) -> None:
        """CC-2: 20 concurrent uploads, count=8 → exactly 2 pass, 18 fail."""
        counter = AtomicUsageCounter(initial=8, limit=DEMO_INVOICE_LIMIT)
        results = await _run_concurrent_attempts(counter, 20)

        successes = sum(1 for r in results if r)
        failures = sum(1 for r in results if not r)

        assert successes == 2, f"Expected 2 successes, got {successes}"
        assert failures == 18, f"Expected 18 failures, got {failures}"
        assert counter.count == 10, f"Final count must be 10, got {counter.count}"

    @pytest.mark.asyncio
    async def test_cc6_single_upload_at_limit(self) -> None:
        """CC-6: Single upload when count=10 → blocked."""
        counter = AtomicUsageCounter(initial=10, limit=DEMO_INVOICE_LIMIT)
        success, count = await counter.try_increment()

        assert not success, "Upload at limit must be rejected"
        assert count == 10, f"Count must remain 10, got {count}"


# ---------------------------------------------------------------------------
# CC-3: 20 concurrent exports, org at count=0
# ---------------------------------------------------------------------------


class TestConcurrentExports:
    """Concurrent master export limit enforcement."""

    @pytest.mark.asyncio
    async def test_cc3_twenty_concurrent_exports_from_zero(self) -> None:
        """CC-3: 20 concurrent exports, count=0 → exactly 10 pass, 10 fail."""
        counter = AtomicUsageCounter(initial=0, limit=DEMO_EXPORT_LIMIT)
        results = await _run_concurrent_attempts(counter, 20)

        successes = sum(1 for r in results if r)
        failures = sum(1 for r in results if not r)

        assert successes == 10, f"Expected 10 successes, got {successes}"
        assert failures == 10, f"Expected 10 failures, got {failures}"
        assert counter.count == 10, f"Final count must be 10, got {counter.count}"


# ---------------------------------------------------------------------------
# CC-4: Mixed uploads + exports concurrently
# ---------------------------------------------------------------------------


class TestConcurrentMixed:
    """Mixed concurrent uploads and exports."""

    @pytest.mark.asyncio
    async def test_cc4_mixed_uploads_and_exports(self) -> None:
        """CC-4: 20 uploads + 20 exports concurrently → each capped at 10."""
        invoice_counter = AtomicUsageCounter(initial=0, limit=DEMO_INVOICE_LIMIT)
        export_counter = AtomicUsageCounter(initial=0, limit=DEMO_EXPORT_LIMIT)

        upload_tasks = [_attempt_increment(invoice_counter) for _ in range(20)]
        export_tasks = [_attempt_increment(export_counter) for _ in range(20)]

        all_results = await asyncio.gather(*upload_tasks, *export_tasks)

        upload_results = all_results[:20]
        export_results = all_results[20:]

        upload_successes = sum(1 for r in upload_results if r)
        export_successes = sum(1 for r in export_results if r)

        assert upload_successes == 10, (
            f"Expected 10 upload successes, got {upload_successes}"
        )
        assert export_successes == 10, (
            f"Expected 10 export successes, got {export_successes}"
        )
        assert invoice_counter.count == 10
        assert export_counter.count == 10


# ---------------------------------------------------------------------------
# CC-5: Paid org (no limits)
# ---------------------------------------------------------------------------


class TestPaidOrgNoLimits:
    """Paid org should never be throttled."""

    @pytest.mark.asyncio
    async def test_cc5_paid_org_twenty_concurrent_uploads(self) -> None:
        """CC-5: Paid org, 20 concurrent uploads → all 20 pass."""
        # Paid orgs use a very high limit (effectively unlimited)
        counter = AtomicUsageCounter(initial=0, limit=999_999)
        results = await _run_concurrent_attempts(counter, 20)

        successes = sum(1 for r in results if r)
        assert successes == 20, f"All 20 must succeed for paid org, got {successes}"
        assert counter.count == 20


# ---------------------------------------------------------------------------
# Invariant: counter never exceeds limit
# ---------------------------------------------------------------------------


class TestCounterInvariants:
    """Verify the atomic counter never exceeds its limit."""

    @pytest.mark.asyncio
    async def test_counter_never_exceeds_limit_under_heavy_load(self) -> None:
        """100 concurrent attempts against limit=10 → count stays at 10."""
        counter = AtomicUsageCounter(initial=0, limit=DEMO_INVOICE_LIMIT)
        results = await _run_concurrent_attempts(counter, 100)

        successes = sum(1 for r in results if r)
        assert successes == 10
        assert counter.count == 10
        assert counter.count <= DEMO_INVOICE_LIMIT, (
            f"INVARIANT VIOLATION: count {counter.count} > limit {DEMO_INVOICE_LIMIT}"
        )

    @pytest.mark.asyncio
    async def test_counter_is_monotonically_increasing(self) -> None:
        """Sequential increments produce monotonically increasing counts."""
        counter = AtomicUsageCounter(initial=0, limit=DEMO_INVOICE_LIMIT)
        counts: list[int] = []

        for _ in range(15):
            _success, count = await counter.try_increment()
            counts.append(count)

        # First 10 should be 1..10, last 5 should all be 10
        for i in range(1, len(counts)):
            assert counts[i] >= counts[i - 1], (
                f"Count decreased: {counts[i-1]} -> {counts[i]}"
            )

        assert counts[-1] == 10


# ---------------------------------------------------------------------------
# SQL template for integration tests (not executed here — reference only)
# ---------------------------------------------------------------------------

ATOMIC_INCREMENT_SQL = """
-- Recommended atomic increment for production use (Section 7.2 of test plan).
-- This single statement is inherently serializable for the row being updated.

UPDATE organizations
SET invoice_count = invoice_count + 1,
    updated_at = NOW()
WHERE id = $1
  AND plan = 'demo'
  AND invoice_count < 10
RETURNING invoice_count;

-- If RETURNING returns no rows, the increment was rejected (at limit or paid).
-- For exports, substitute master_export_count and its limit.
"""
