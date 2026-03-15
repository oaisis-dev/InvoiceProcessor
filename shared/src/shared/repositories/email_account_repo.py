"""Repository for email_accounts table (OAuth-connected email accounts).

Handles CRUD for accounts that the email intake worker polls. Tokens are stored
encrypted, and this repo reads or writes the ciphertext columns directly.
Encryption and decryption are the caller's responsibility.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

from shared.db import SupabaseClientManager

logger = logging.getLogger(__name__)

TABLE = "email_accounts"

# Auto-deactivate an account after this many consecutive failures.
MAX_CONSECUTIVE_FAILURES = 5


class EmailAccountRepository:
    """CRUD operations for the ``email_accounts`` table."""

    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def get_active_accounts(self) -> list[dict[str, Any]]:
        """Return verified, active accounts that the worker is allowed to poll."""
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("is_active", True)
            .eq("last_verification_status", "verified")
            .is_("disconnected_at", "null")
            .lt("consecutive_failures", MAX_CONSECUTIVE_FAILURES)
            .execute()
        )
        result: list[dict[str, Any]] = response.data or []  # type: ignore[assignment]
        return result

    def update_tokens(
        self,
        account_id: str,
        access_token_encrypted: str,
        refresh_token_encrypted: str,
        token_expires_at: str,
    ) -> None:
        """Persist refreshed OAuth tokens (already encrypted by the caller)."""
        timestamp = datetime.now(UTC).isoformat()
        data: dict[str, Any] = {
            "access_token_encrypted": access_token_encrypted,
            "refresh_token_encrypted": refresh_token_encrypted,
            "token_expires_at": token_expires_at,
            "updated_at": timestamp,
        }
        self._db.client.table(TABLE).update(data).eq("id", account_id).execute()
        logger.info("Updated tokens for email account %s", account_id)

    def update_last_polled(self, account_id: str) -> None:
        """Record a healthy poll and clear any transient worker warning state."""
        timestamp = datetime.now(UTC).isoformat()
        data: dict[str, Any] = {
            "last_polled_at": timestamp,
            "last_error": None,
            "consecutive_failures": 0,
            "updated_at": timestamp,
        }
        self._db.client.table(TABLE).update(data).eq("id", account_id).execute()

    def record_poll_warning(self, account_id: str, warning: str) -> None:
        """Persist a non-fatal worker warning without disabling the inbox."""
        timestamp = datetime.now(UTC).isoformat()
        data: dict[str, Any] = {
            "last_polled_at": timestamp,
            "last_error": warning[:500],
            "consecutive_failures": 0,
            "updated_at": timestamp,
        }
        self._db.client.table(TABLE).update(data).eq("id", account_id).execute()
        logger.warning("Recorded worker warning for email account %s: %s", account_id, warning)

    def record_failure(self, account_id: str, error: str) -> None:
        """Increment the failure counter and auto-deactivate if over the limit."""
        response = (
            self._db.client.table(TABLE)
            .select("consecutive_failures")
            .eq("id", account_id)
            .single()
            .execute()
        )
        current: int = 0
        if response and response.data:
            row: dict[str, Any] = response.data  # type: ignore[assignment]
            current = int(row.get("consecutive_failures", 0))

        new_count = current + 1
        timestamp = datetime.now(UTC).isoformat()
        data: dict[str, Any] = {
            "consecutive_failures": new_count,
            "last_error": error[:500],
            "updated_at": timestamp,
        }

        if new_count >= MAX_CONSECUTIVE_FAILURES:
            data["is_active"] = False
            logger.warning(
                "Deactivating email account %s after %d consecutive failures",
                account_id,
                new_count,
            )

        self._db.client.table(TABLE).update(data).eq("id", account_id).execute()
        logger.info(
            "Recorded failure for email account %s (%d consecutive)",
            account_id,
            new_count,
        )
