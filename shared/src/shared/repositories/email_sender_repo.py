"""Repository helpers for approved email senders and candidate sender discovery."""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

from shared.db import SupabaseClientManager

logger = logging.getLogger(__name__)

ALLOWED_SENDERS_TABLE = "email_allowed_senders"
RECOMMENDATIONS_TABLE = "email_sender_recommendations"
DISCOVERY_EVENTS_TABLE = "email_sender_discovery_events"


def normalize_email_address(value: str) -> str:
    return value.strip().lower()


class EmailSenderRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def get_effective_allowed_senders(
        self, org_id: str, location_id: str
    ) -> tuple[set[str], str]:
        """Return the effective allowlist and the scope it came from."""
        location_response = (
            self._db.client.table(ALLOWED_SENDERS_TABLE)
            .select("email_address")
            .eq("org_id", org_id)
            .eq("location_id", location_id)
            .execute()
        )
        location_rows: list[dict[str, Any]] = location_response.data or []  # type: ignore[assignment]
        if location_rows:
            return (
                {
                    normalize_email_address(str(row.get("email_address") or ""))
                    for row in location_rows
                    if str(row.get("email_address") or "").strip()
                },
                "location",
            )

        org_response = (
            self._db.client.table(ALLOWED_SENDERS_TABLE)
            .select("email_address")
            .eq("org_id", org_id)
            .is_("location_id", "null")
            .execute()
        )
        org_rows: list[dict[str, Any]] = org_response.data or []  # type: ignore[assignment]
        if org_rows:
            return (
                {
                    normalize_email_address(str(row.get("email_address") or ""))
                    for row in org_rows
                    if str(row.get("email_address") or "").strip()
                },
                "org",
            )

        return set(), "none"

    def upsert_sender_recommendation(
        self,
        *,
        org_id: str,
        location_id: str,
        email_account_id: str | None,
        message_id: str,
        sender_email: str,
        sender_name: str | None,
        sample_subject: str,
        source_reason: str = "subject_keyword_match",
    ) -> bool:
        normalized_sender = normalize_email_address(sender_email)
        normalized_message_id = str(message_id or "").strip()
        if not normalized_sender or not normalized_message_id:
            return False

        existing_event_response = (
            self._db.client.table(DISCOVERY_EVENTS_TABLE)
            .select("id")
            .eq("org_id", org_id)
            .eq("location_id", location_id)
            .eq("message_id", normalized_message_id)
            .maybe_single()
            .execute()
        )
        existing_event = (
            existing_event_response.data
            if existing_event_response and existing_event_response.data
            else None
        )
        if existing_event:
            return False

        existing_response = (
            self._db.client.table(RECOMMENDATIONS_TABLE)
            .select("id, status, seen_count, first_seen_at")
            .eq("org_id", org_id)
            .eq("location_id", location_id)
            .eq("sender_email", normalized_sender)
            .maybe_single()
            .execute()
        )
        existing: dict[str, Any] | None = (
            existing_response.data if existing_response and existing_response.data else None
        )  # type: ignore[assignment]

        timestamp = datetime.now(UTC).isoformat()

        if existing:
            next_seen_count = int(existing.get("seen_count", 0)) + 1
            updates: dict[str, Any] = {
                "email_account_id": email_account_id,
                "sender_email": normalized_sender,
                "sender_name": sender_name,
                "sample_subject": sample_subject,
                "source_reason": source_reason,
                "last_seen_at": timestamp,
                "seen_count": next_seen_count,
                "updated_at": timestamp,
            }
            self._db.client.table(RECOMMENDATIONS_TABLE).update(updates).eq(
                "id", existing["id"]
            ).execute()
        else:
            self._db.client.table(RECOMMENDATIONS_TABLE).insert(
                {
                    "org_id": org_id,
                    "location_id": location_id,
                    "email_account_id": email_account_id,
                    "sender_email": normalized_sender,
                    "sender_name": sender_name,
                    "sample_subject": sample_subject,
                    "source_reason": source_reason,
                    "status": "pending",
                    "first_seen_at": timestamp,
                    "last_seen_at": timestamp,
                    "seen_count": 1,
                }
            ).execute()

        self._db.client.table(DISCOVERY_EVENTS_TABLE).insert(
            {
                "org_id": org_id,
                "location_id": location_id,
                "email_account_id": email_account_id,
                "message_id": normalized_message_id,
                "sender_email": normalized_sender,
            }
        ).execute()
        return True

    def mark_recommendations_approved(
        self, *, org_id: str, sender_email: str, location_id: str | None = None
    ) -> None:
        normalized_sender = normalize_email_address(sender_email)
        if not normalized_sender:
            return

        query = (
            self._db.client.table(RECOMMENDATIONS_TABLE)
            .update({"status": "approved", "updated_at": datetime.now(UTC).isoformat()})
            .eq("org_id", org_id)
            .eq("sender_email", normalized_sender)
        )
        if location_id is None:
            query.execute()
        else:
            query.eq("location_id", location_id).execute()
