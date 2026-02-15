from __future__ import annotations

from datetime import UTC, datetime
from unittest.mock import MagicMock, call

import pytest
from src.domain.enums import InvoiceStatus, Source
from src.domain.models import InvoiceRecord
from src.pipeline.steps.duplicate_check import DuplicateCheckStep


def _make_invoice(**overrides: object) -> InvoiceRecord:
    defaults: dict = {
        "id": "inv-001",
        "org_id": "org-001",
        "status": InvoiceStatus.processing,
        "source": Source.web_upload,
        "original_filename": "test.pdf",
        "stored_path": "invoices/inv-001/test.pdf",
        "vendor_name": "Sysco",
        "invoice_number": "INV-123",
        "invoice_date": "2025-01-15",
        "total_amount": 1234.56,
        "metadata": {
            "Invoice Information": {"number": "INV-123", "date": "2025-01-15", "total": "1234.56"},
            "Vendor Information": {"name": "Sysco"},
        },
        "uploaded_at": datetime(2025, 1, 15, tzinfo=UTC),
    }
    defaults.update(overrides)
    return InvoiceRecord(**defaults)  # type: ignore[arg-type]


def _make_repo() -> MagicMock:
    repo = MagicMock()
    repo.find_duplicates.return_value = []
    return repo


class TestShouldRun:
    @pytest.mark.asyncio
    async def test_true_when_not_checked(self) -> None:
        step = DuplicateCheckStep(MagicMock())
        invoice = _make_invoice()
        assert await step.should_run(invoice) is True

    @pytest.mark.asyncio
    async def test_false_when_already_checked(self) -> None:
        step = DuplicateCheckStep(MagicMock())
        invoice = _make_invoice(
            metadata={"duplicate_checked": True, "Invoice Information": {}}
        )
        assert await step.should_run(invoice) is False

    @pytest.mark.asyncio
    async def test_false_when_vendor_name_none(self) -> None:
        step = DuplicateCheckStep(MagicMock())
        invoice = _make_invoice(vendor_name=None)
        assert await step.should_run(invoice) is False

    @pytest.mark.asyncio
    async def test_false_when_invoice_number_none(self) -> None:
        step = DuplicateCheckStep(MagicMock())
        invoice = _make_invoice(invoice_number=None)
        assert await step.should_run(invoice) is False


class TestExecuteNoDuplicates:
    @pytest.mark.asyncio
    async def test_sets_status_none(self) -> None:
        repo = _make_repo()
        step = DuplicateCheckStep(repo)
        invoice = _make_invoice()

        result = await step.execute(invoice)

        repo.update_duplicate_status.assert_called_once_with(
            "inv-001", status="none"
        )
        assert result.duplicate_status == "none"

    @pytest.mark.asyncio
    async def test_marks_metadata_checked(self) -> None:
        repo = _make_repo()
        step = DuplicateCheckStep(repo)
        invoice = _make_invoice()

        result = await step.execute(invoice)

        repo.update_metadata.assert_called_once_with(
            "inv-001", {"duplicate_checked": True}
        )
        assert result.metadata["duplicate_checked"] is True

    @pytest.mark.asyncio
    async def test_returns_invoice_record(self) -> None:
        repo = _make_repo()
        step = DuplicateCheckStep(repo)
        invoice = _make_invoice()

        result = await step.execute(invoice)

        assert isinstance(result, InvoiceRecord)
        assert result.id == "inv-001"


class TestExecuteWithDuplicates:
    @pytest.mark.asyncio
    async def test_single_match_sets_suspected(self) -> None:
        existing = _make_invoice(
            id="inv-existing",
            uploaded_at=datetime(2025, 1, 10, tzinfo=UTC),
            duplicate_group_id=None,
        )
        repo = _make_repo()
        repo.find_duplicates.return_value = [existing]
        step = DuplicateCheckStep(repo)
        invoice = _make_invoice(uploaded_at=datetime(2025, 1, 15, tzinfo=UTC))

        result = await step.execute(invoice)

        assert result.duplicate_status == "suspected"
        assert result.duplicate_of == "inv-existing"
        assert result.duplicate_group_id is not None

    @pytest.mark.asyncio
    async def test_sets_duplicate_of_to_earliest(self) -> None:
        """duplicate_of should point to the invoice with the earliest uploaded_at."""
        older = _make_invoice(
            id="inv-older",
            uploaded_at=datetime(2025, 1, 5, tzinfo=UTC),
            duplicate_group_id=None,
        )
        newer = _make_invoice(
            id="inv-newer",
            uploaded_at=datetime(2025, 1, 10, tzinfo=UTC),
            duplicate_group_id=None,
        )
        repo = _make_repo()
        repo.find_duplicates.return_value = [newer, older]
        step = DuplicateCheckStep(repo)
        invoice = _make_invoice(uploaded_at=datetime(2025, 1, 15, tzinfo=UTC))

        result = await step.execute(invoice)

        assert result.duplicate_of == "inv-older"

    @pytest.mark.asyncio
    async def test_joins_existing_group(self) -> None:
        """When a match already has a group_id, the new invoice joins it."""
        existing = _make_invoice(
            id="inv-existing",
            uploaded_at=datetime(2025, 1, 10, tzinfo=UTC),
            duplicate_group_id="group-abc",
        )
        repo = _make_repo()
        repo.find_duplicates.return_value = [existing]
        step = DuplicateCheckStep(repo)
        invoice = _make_invoice(uploaded_at=datetime(2025, 1, 15, tzinfo=UTC))

        result = await step.execute(invoice)

        assert result.duplicate_group_id == "group-abc"

    @pytest.mark.asyncio
    async def test_creates_new_group_when_no_existing(self) -> None:
        """When no match has a group_id, a new UUID is generated."""
        existing = _make_invoice(
            id="inv-existing",
            uploaded_at=datetime(2025, 1, 10, tzinfo=UTC),
            duplicate_group_id=None,
        )
        repo = _make_repo()
        repo.find_duplicates.return_value = [existing]
        step = DuplicateCheckStep(repo)
        invoice = _make_invoice(uploaded_at=datetime(2025, 1, 15, tzinfo=UTC))

        result = await step.execute(invoice)

        assert result.duplicate_group_id is not None
        # Existing match should also be updated to join the group
        update_calls = repo.update_duplicate_status.call_args_list
        # First call: flag current invoice; second call: update match
        assert len(update_calls) == 2

    @pytest.mark.asyncio
    async def test_updates_unchecked_match_to_suspected(self) -> None:
        """When a match has duplicate_status='unchecked', it should be set to 'suspected'."""
        existing = _make_invoice(
            id="inv-existing",
            uploaded_at=datetime(2025, 1, 10, tzinfo=UTC),
            duplicate_group_id=None,
            duplicate_status="unchecked",
        )
        repo = _make_repo()
        repo.find_duplicates.return_value = [existing]
        step = DuplicateCheckStep(repo)
        invoice = _make_invoice(uploaded_at=datetime(2025, 1, 15, tzinfo=UTC))

        await step.execute(invoice)

        # Second update_duplicate_status call updates the match
        match_update = repo.update_duplicate_status.call_args_list[1]
        assert match_update == call(
            "inv-existing",
            duplicate_group_id=invoice.duplicate_group_id,
            status="suspected",
        )

    @pytest.mark.asyncio
    async def test_preserves_dismissed_status_on_match(self) -> None:
        """If a match has status='dismissed', don't overwrite it to 'suspected'."""
        existing = _make_invoice(
            id="inv-existing",
            uploaded_at=datetime(2025, 1, 10, tzinfo=UTC),
            duplicate_group_id=None,
            duplicate_status="dismissed",
        )
        repo = _make_repo()
        repo.find_duplicates.return_value = [existing]
        step = DuplicateCheckStep(repo)
        invoice = _make_invoice(uploaded_at=datetime(2025, 1, 15, tzinfo=UTC))

        await step.execute(invoice)

        match_update = repo.update_duplicate_status.call_args_list[1]
        assert match_update == call(
            "inv-existing",
            duplicate_group_id=invoice.duplicate_group_id,
            status="dismissed",
        )

    @pytest.mark.asyncio
    async def test_skips_match_already_in_group(self) -> None:
        """If a match already has the same group_id, don't update it again."""
        group_id = "group-abc"
        existing = _make_invoice(
            id="inv-existing",
            uploaded_at=datetime(2025, 1, 10, tzinfo=UTC),
            duplicate_group_id=group_id,
            duplicate_status="suspected",
        )
        repo = _make_repo()
        repo.find_duplicates.return_value = [existing]
        step = DuplicateCheckStep(repo)
        invoice = _make_invoice(uploaded_at=datetime(2025, 1, 15, tzinfo=UTC))

        await step.execute(invoice)

        # Only one update_duplicate_status call — for the current invoice
        assert repo.update_duplicate_status.call_count == 1


class TestAdvisoryLock:
    @pytest.mark.asyncio
    async def test_lock_acquired_and_released(self) -> None:
        repo = _make_repo()
        step = DuplicateCheckStep(repo)
        invoice = _make_invoice()

        await step.execute(invoice)

        repo.advisory_lock.assert_called_once()
        repo.advisory_unlock.assert_called_once()
        # Same key used for lock and unlock
        lock_key = repo.advisory_lock.call_args[0][0]
        unlock_key = repo.advisory_unlock.call_args[0][0]
        assert lock_key == unlock_key

    @pytest.mark.asyncio
    async def test_lock_released_on_error(self) -> None:
        repo = _make_repo()
        repo.find_duplicates.side_effect = RuntimeError("DB error")
        step = DuplicateCheckStep(repo)
        invoice = _make_invoice()

        with pytest.raises(RuntimeError, match="DB error"):
            await step.execute(invoice)

        repo.advisory_lock.assert_called_once()
        repo.advisory_unlock.assert_called_once()


class TestComputeLockKey:
    def test_deterministic(self) -> None:
        key1 = DuplicateCheckStep._compute_lock_key("org-1", "Sysco", "INV-001")
        key2 = DuplicateCheckStep._compute_lock_key("org-1", "Sysco", "INV-001")
        assert key1 == key2

    def test_case_insensitive(self) -> None:
        key1 = DuplicateCheckStep._compute_lock_key("org-1", "SYSCO", "inv-001")
        key2 = DuplicateCheckStep._compute_lock_key("org-1", "sysco", "INV-001")
        assert key1 == key2

    def test_different_keys_for_different_invoices(self) -> None:
        key1 = DuplicateCheckStep._compute_lock_key("org-1", "Sysco", "INV-001")
        key2 = DuplicateCheckStep._compute_lock_key("org-1", "Sysco", "INV-002")
        assert key1 != key2

    def test_returns_int(self) -> None:
        key = DuplicateCheckStep._compute_lock_key("org-1", "Sysco", "INV-001")
        assert isinstance(key, int)

    def test_fits_in_js_number_safe_range(self) -> None:
        """Lock key must fit in JS Number.MAX_SAFE_INTEGER (2^53) for TS parity."""
        key = DuplicateCheckStep._compute_lock_key("org-1", "Sysco", "INV-001")
        assert -(2**47) <= key < 2**47  # 6-byte signed range
