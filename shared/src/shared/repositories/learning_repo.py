"""Repositories for agent self-learning tables."""

from __future__ import annotations

import hashlib
import logging
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from shared.db import SupabaseClientManager

logger = logging.getLogger(__name__)

ENTRIES_TABLE = "agent_learning_entries"
COMPACTED_TABLE = "agent_learning_compacted"


@dataclass
class LearningEntry:
    id: str
    org_id: str
    type: str
    subject: str | None
    original: str | None
    corrected: str | None
    context: dict[str, Any] = field(default_factory=dict)
    source: str = "user"
    is_active: bool = True
    created_at: datetime | None = None
    updated_at: datetime | None = None


@dataclass
class CompactedLearning:
    org_id: str
    prompt_text: str = ""
    rules: list[dict[str, Any]] = field(default_factory=list)
    entry_hash: str = ""
    entry_count: int = 0
    updated_at: datetime | None = None


class LearningEntryRepository:
    """CRUD for agent_learning_entries table."""

    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def insert(
        self,
        org_id: str,
        type: str,
        subject: str | None = None,
        original: str | None = None,
        corrected: str | None = None,
        context: dict[str, Any] | None = None,
        source: str = "user",
    ) -> LearningEntry:
        """Insert a new learning entry."""
        row = {
            "org_id": org_id,
            "type": type,
            "subject": subject,
            "original": original,
            "corrected": corrected,
            "context": context or {},
            "source": source,
            "is_active": True,
        }
        response = self._db.client.table(ENTRIES_TABLE).insert(row).execute()
        data = response.data[0]
        return self._to_entry(data)

    def list_active(self, org_id: str) -> list[LearningEntry]:
        """List all active entries for an org (for compaction input)."""
        response = (
            self._db.client.table(ENTRIES_TABLE)
            .select("*")
            .eq("org_id", org_id)
            .eq("is_active", True)
            .order("created_at")
            .execute()
        )
        return [self._to_entry(row) for row in (response.data or [])]

    def list_entries(
        self,
        org_id: str,
        type: str | None = None,
        limit: int = 100,
    ) -> list[LearningEntry]:
        """List entries for an org with optional type filter."""
        query = (
            self._db.client.table(ENTRIES_TABLE)
            .select("*")
            .eq("org_id", org_id)
        )
        if type:
            query = query.eq("type", type)
        query = query.order("created_at", desc=True).limit(limit)
        response = query.execute()
        return [self._to_entry(row) for row in (response.data or [])]

    def deactivate(self, learning_id: str) -> None:
        """Soft-delete a learning entry."""
        self._db.client.table(ENTRIES_TABLE).update(
            {"is_active": False, "updated_at": "now()"}
        ).eq("id", learning_id).execute()

    @staticmethod
    def compute_entry_hash(entries: list[LearningEntry]) -> str:
        """MD5 hash of sorted active entry IDs for change detection."""
        ids_str = ",".join(sorted(e.id for e in entries))
        return hashlib.md5(ids_str.encode()).hexdigest()

    @staticmethod
    def _to_entry(row: dict[str, Any]) -> LearningEntry:
        return LearningEntry(
            id=row["id"],
            org_id=row["org_id"],
            type=row["type"],
            subject=row.get("subject"),
            original=row.get("original"),
            corrected=row.get("corrected"),
            context=row.get("context") or {},
            source=row.get("source", "user"),
            is_active=row.get("is_active", True),
            created_at=row.get("created_at"),
            updated_at=row.get("updated_at"),
        )


class LearningCompactedRepository:
    """CRUD for agent_learning_compacted table."""

    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def get(self, org_id: str) -> CompactedLearning | None:
        """Get compacted learning for an org."""
        response = (
            self._db.client.table(COMPACTED_TABLE)
            .select("*")
            .eq("org_id", org_id)
            .maybe_single()
            .execute()
        )
        if not response or not response.data:
            return None
        return self._to_compacted(response.data)

    def upsert(
        self,
        org_id: str,
        prompt_text: str,
        rules: list[dict[str, Any]],
        entry_hash: str,
        entry_count: int,
    ) -> None:
        """Insert or update compacted learning for an org."""
        self._db.client.table(COMPACTED_TABLE).upsert(
            {
                "org_id": org_id,
                "prompt_text": prompt_text,
                "rules": rules,
                "entry_hash": entry_hash,
                "entry_count": entry_count,
                "updated_at": "now()",
            },
            on_conflict="org_id",
        ).execute()

    @staticmethod
    def _to_compacted(row: dict[str, Any]) -> CompactedLearning:
        return CompactedLearning(
            org_id=row["org_id"],
            prompt_text=row.get("prompt_text", ""),
            rules=row.get("rules") or [],
            entry_hash=row.get("entry_hash", ""),
            entry_count=row.get("entry_count", 0),
            updated_at=row.get("updated_at"),
        )
