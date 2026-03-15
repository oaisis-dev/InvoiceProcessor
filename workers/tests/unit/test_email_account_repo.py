from __future__ import annotations

from unittest.mock import MagicMock

from shared.repositories.email_account_repo import MAX_CONSECUTIVE_FAILURES, EmailAccountRepository


def _make_db_mock() -> MagicMock:
    db = MagicMock()
    db.client = MagicMock()
    return db


class TestGetActiveAccounts:
    def test_filters_to_verified_connected_active_accounts(self) -> None:
        db = _make_db_mock()
        end = (
            db.client.table.return_value.select.return_value.eq.return_value.eq.return_value
            .is_.return_value.lt.return_value
        )
        end.execute.return_value.data = [{"id": "acct-001"}]

        repo = EmailAccountRepository(db)
        result = repo.get_active_accounts()

        assert result == [{"id": "acct-001"}]
        db.client.table.assert_called_once_with("email_accounts")
        select_chain = db.client.table.return_value.select.return_value
        select_chain.eq.assert_called_once_with("is_active", True)
        select_chain.eq.return_value.eq.assert_called_once_with(
            "last_verification_status", "verified"
        )
        select_chain.eq.return_value.eq.return_value.is_.assert_called_once_with(
            "disconnected_at", "null"
        )
        select_chain.eq.return_value.eq.return_value.is_.return_value.lt.assert_called_once_with(
            "consecutive_failures", MAX_CONSECUTIVE_FAILURES
        )


class TestPollStatusUpdates:
    def test_update_last_polled_clears_worker_warning_fields(self) -> None:
        db = _make_db_mock()

        repo = EmailAccountRepository(db)
        repo.update_last_polled("acct-001")

        update_call = db.client.table.return_value.update.call_args
        assert update_call is not None
        payload = update_call.args[0]
        assert payload["last_error"] is None
        assert payload["consecutive_failures"] == 0
        assert payload["last_polled_at"]
        assert payload["updated_at"]

    def test_record_poll_warning_persists_non_fatal_error(self) -> None:
        db = _make_db_mock()

        repo = EmailAccountRepository(db)
        repo.record_poll_warning("acct-001", "mark-as-read failure")

        update_call = db.client.table.return_value.update.call_args
        assert update_call is not None
        payload = update_call.args[0]
        assert payload["last_error"] == "mark-as-read failure"
        assert payload["consecutive_failures"] == 0
        assert payload["last_polled_at"]
        assert payload["updated_at"]
