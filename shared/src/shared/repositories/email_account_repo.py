"""Repository for email_accounts table (OAuth-connected email accounts).

Handles CRUD for accounts that the email intake worker polls.  Tokens
are stored encrypted — this repo reads/writes the ciphertext columns
directly; encryption/decryption is the caller's responsibility.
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
        """Return all active accounts that haven't hit the failure limit."""
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("is_active", True)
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
        data: dict[str, Any] = {
            "access_token_encrypted": access_token_encrypted,
            "refresh_token_encrypted": refresh_token_encrypted,
            "token_expires_at": token_expires_at,
            "updated_at": datetime.now(UTC).isoformat(),
        }
        self._db.client.table(TABLE).update(data).eq("id", account_id).execute()
        logger.info("Updated tokens for email account %s", account_id)

    def update_last_polled(self, account_id: str) -> None:
        """Record a successful poll — resets failures and updates timestamp."""
        data: dict[str, Any] = {
            "last_polled_at": datetime.now(UTC).isoformat(),
            "last_error": None,
            "consecutive_failures": 0,
            "updated_at": datetime.now(UTC).isoformat(),
        }
        self._db.client.table(TABLE).update(data).eq("id", account_id).execute()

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
        data: dict[str, Any] = {
            "consecutive_failures": new_count,
            "last_error": error[:500],
            "updated_at": datetime.now(UTC).isoformat(),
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
