from __future__ import annotations

import importlib
import sys
from types import ModuleType, SimpleNamespace
from unittest.mock import MagicMock

stub_shared_db = ModuleType("shared.db")
stub_shared_db.SupabaseClientManager = object
sys.modules.setdefault("shared.db", stub_shared_db)

EmailSenderRepository = importlib.import_module(
    "shared.repositories.email_sender_repo"
).EmailSenderRepository


def _make_db_mock() -> MagicMock:
    db = MagicMock()
    db.client = MagicMock()
    return db


class TestGetEffectiveAllowedSenders:
    def test_prefers_location_scope_when_location_senders_exist(self) -> None:
        db = _make_db_mock()
        table = db.client.table.return_value
        location_select = MagicMock()
        table.select.return_value = location_select
        location_query = location_select.eq.return_value.eq.return_value
        location_query.execute.return_value = SimpleNamespace(
            data=[{"email_address": " Loc@Vendor.com "}]
        )

        repo = EmailSenderRepository(db)
        senders, scope = repo.get_effective_allowed_senders("org-1", "loc-1")

        assert scope == "location"
        assert senders == {"loc@vendor.com"}
        table.select.assert_called_once_with("email_address")

    def test_falls_back_to_org_scope_when_location_scope_is_empty(self) -> None:
        db = _make_db_mock()
        table = db.client.table.return_value
        location_select = MagicMock()
        org_select = MagicMock()
        table.select.side_effect = [location_select, org_select]
        location_query = location_select.eq.return_value.eq.return_value
        location_query.execute.return_value = SimpleNamespace(data=[])
        org_query = org_select.eq.return_value.is_.return_value
        org_query.execute.return_value = SimpleNamespace(
            data=[{"email_address": "billing@vendor.com"}]
        )

        repo = EmailSenderRepository(db)
        senders, scope = repo.get_effective_allowed_senders("org-1", "loc-1")

        assert scope == "org"
        assert senders == {"billing@vendor.com"}
        org_select.eq.return_value.is_.assert_called_once_with("location_id", "null")


class TestUpsertSenderRecommendation:
    def test_inserts_pending_recommendation_when_sender_is_new(self) -> None:
        db = _make_db_mock()
        recommendation_table = MagicMock()
        event_table = MagicMock()
        db.client.table.side_effect = lambda name: (
            event_table if name == "email_sender_discovery_events" else recommendation_table
        )
        event_lookup = (
            event_table.select.return_value.eq.return_value.eq.return_value.eq.return_value.maybe_single.return_value
        )
        event_lookup.execute.return_value = SimpleNamespace(data=None)
        recommendation_lookup = (
            recommendation_table.select.return_value.eq.return_value.eq.return_value.eq.return_value.maybe_single.return_value
        )
        recommendation_lookup.execute.return_value = SimpleNamespace(data=None)

        repo = EmailSenderRepository(db)
        was_recorded = repo.upsert_sender_recommendation(
            org_id="org-1",
            location_id="loc-1",
            email_account_id="acct-1",
            message_id="<msg-1@example.com>",
            sender_email=" Billing@Vendor.com ",
            sender_name="Vendor AP",
            sample_subject="Invoice #1001",
        )

        assert was_recorded is True
        insert_call = recommendation_table.insert.call_args
        assert insert_call is not None
        payload = insert_call.args[0]
        assert payload["sender_email"] == "billing@vendor.com"
        assert payload["status"] == "pending"
        assert payload["seen_count"] == 1
        event_insert_call = event_table.insert.call_args
        assert event_insert_call is not None
        assert event_insert_call.args[0]["message_id"] == "<msg-1@example.com>"

    def test_returns_false_when_the_same_message_was_already_recorded(self) -> None:
        db = _make_db_mock()
        event_table = MagicMock()
        db.client.table.return_value = event_table
        event_lookup = (
            event_table.select.return_value.eq.return_value.eq.return_value.eq.return_value.maybe_single.return_value
        )
        event_lookup.execute.return_value = SimpleNamespace(data={"id": "evt-1"})

        repo = EmailSenderRepository(db)
        was_recorded = repo.upsert_sender_recommendation(
            org_id="org-1",
            location_id="loc-1",
            email_account_id="acct-1",
            message_id="<msg-1@example.com>",
            sender_email=" Billing@Vendor.com ",
            sender_name="Vendor AP",
            sample_subject="Invoice #1001",
        )

        assert was_recorded is False
        event_table.insert.assert_not_called()

    def test_marks_matching_recommendations_approved_for_a_scope(self) -> None:
        db = _make_db_mock()
        table = db.client.table.return_value
        update_query = MagicMock()
        table.update.return_value = update_query
        update_query.eq.return_value.eq.return_value.eq.return_value.execute.return_value = None

        repo = EmailSenderRepository(db)
        repo.mark_recommendations_approved(
            org_id="org-1",
            sender_email=" Billing@Vendor.com ",
            location_id="loc-1",
        )

        update_query.eq.assert_any_call("org_id", "org-1")
        update_query.eq.return_value.eq.assert_called_once_with(
            "sender_email", "billing@vendor.com"
        )
        update_query.eq.return_value.eq.return_value.eq.assert_called_once_with(
            "location_id", "loc-1"
        )
