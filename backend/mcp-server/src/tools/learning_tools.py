"""Learning tools -- self-learning entry management and compaction."""

from __future__ import annotations

from dataclasses import asdict
from typing import Any

from shared.repositories.learning_repo import (
    LearningCompactedRepository,
    LearningEntryRepository,
)

from src.main import db, mcp

_entry_repo = LearningEntryRepository(db)
_compacted_repo = LearningCompactedRepository(db)


@mcp.tool()
def save_learning(
    org_id: str,
    type: str,
    subject: str | None = None,
    original: str | None = None,
    corrected: str | None = None,
    context: dict[str, Any] | None = None,
    source: str = "user",
) -> dict[str, Any]:
    """Save a new learning entry (correction or override).

    Type must be one of: category_correction, extraction_correction,
    vendor_mapping, validation_override, general.
    Source must be one of: user, system, import.
    """
    entry = _entry_repo.insert(
        org_id=org_id,
        type=type,
        subject=subject,
        original=original,
        corrected=corrected,
        context=context,
        source=source,
    )
    return {"status": "ok", "id": entry.id, "org_id": org_id}


@mcp.tool()
def get_org_learnings(org_id: str) -> dict[str, Any]:
    """Get compacted learnings for an org plus a needs_compaction flag.

    Returns {prompt_text, rules, entry_hash, needs_compaction}.
    The agent should re-compact when needs_compaction is true.
    """
    compacted = _compacted_repo.get(org_id)
    active_entries = _entry_repo.list_active(org_id)
    current_hash = LearningEntryRepository.compute_entry_hash(active_entries)

    if compacted is None:
        return {
            "prompt_text": "",
            "rules": [],
            "entry_hash": "",
            "entry_count": len(active_entries),
            "needs_compaction": len(active_entries) > 0,
        }

    return {
        "prompt_text": compacted.prompt_text,
        "rules": compacted.rules,
        "entry_hash": compacted.entry_hash,
        "entry_count": compacted.entry_count,
        "needs_compaction": current_hash != compacted.entry_hash,
    }


@mcp.tool()
def list_active_learnings(org_id: str) -> list[dict[str, Any]]:
    """List all active learning entries for an org (used during compaction).

    Returns full entry details ordered by created_at ascending.
    """
    entries = _entry_repo.list_active(org_id)
    results = []
    for e in entries:
        d = asdict(e)
        for key in ("created_at", "updated_at"):
            if d.get(key) and hasattr(d[key], "isoformat"):
                d[key] = d[key].isoformat()
        results.append(d)
    return results


@mcp.tool()
def save_compacted_learnings(
    org_id: str,
    prompt_text: str,
    rules: list[dict[str, Any]],
    entry_hash: str,
    entry_count: int,
) -> dict[str, str]:
    """Save LLM-compacted learnings for an org (upsert on org_id)."""
    _compacted_repo.upsert(
        org_id=org_id,
        prompt_text=prompt_text,
        rules=rules,
        entry_hash=entry_hash,
        entry_count=entry_count,
    )
    return {"status": "ok", "org_id": org_id}


@mcp.tool()
def list_learnings(
    org_id: str,
    type: str | None = None,
    limit: int = 100,
) -> list[dict[str, Any]]:
    """List learning entries for an org (for UI management).

    Optionally filter by type. Returns most recent first.
    """
    entries = _entry_repo.list_entries(org_id, type=type, limit=limit)
    results = []
    for e in entries:
        d = asdict(e)
        for key in ("created_at", "updated_at"):
            if d.get(key) and hasattr(d[key], "isoformat"):
                d[key] = d[key].isoformat()
        results.append(d)
    return results


@mcp.tool()
def deactivate_learning(learning_id: str) -> dict[str, str]:
    """Soft-delete a learning entry by setting is_active=false."""
    _entry_repo.deactivate(learning_id)
    return {"status": "ok", "learning_id": learning_id}
