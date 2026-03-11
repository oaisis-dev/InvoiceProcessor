"""Tests for learning_tools MCP wrappers."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest

from shared.repositories.learning_repo import (
    CompactedLearning,
    LearningEntry,
    LearningEntryRepository,
)


def _make_entry(**overrides) -> LearningEntry:
    defaults = dict(
        id="entry-001",
        org_id="org-001",
        type="category_correction",
        subject="Sysco",
        original="COS-PRODUCE",
        corrected="COS-SEAFOOD",
        context={},
        source="user",
        is_active=True,
        created_at=None,
        updated_at=None,
    )
    defaults.update(overrides)
    return LearningEntry(**defaults)


class TestSaveLearning:
    def test_inserts_and_returns_ok(self, mock_db):
        entry = _make_entry()
        with patch("src.tools.learning_tools._entry_repo") as mock_repo:
            mock_repo.insert.return_value = entry
            from src.tools.learning_tools import save_learning
            result = save_learning(
                org_id="org-001",
                type="category_correction",
                subject="Sysco",
                original="COS-PRODUCE",
                corrected="COS-SEAFOOD",
            )

        assert result["status"] == "ok"
        assert result["id"] == "entry-001"
        mock_repo.insert.assert_called_once()


class TestGetOrgLearnings:
    def test_returns_empty_when_no_compacted(self, mock_db):
        with (
            patch("src.tools.learning_tools._compacted_repo") as mock_compacted,
            patch("src.tools.learning_tools._entry_repo") as mock_entry,
        ):
            mock_compacted.get.return_value = None
            mock_entry.list_active.return_value = []
            from src.tools.learning_tools import get_org_learnings
            result = get_org_learnings("org-001")

        assert result["prompt_text"] == ""
        assert result["needs_compaction"] is False

    def test_needs_compaction_when_hash_differs(self, mock_db):
        compacted = CompactedLearning(
            org_id="org-001",
            prompt_text="old rules",
            rules=[],
            entry_hash="old-hash",
            entry_count=2,
        )
        entries = [_make_entry(id="e1"), _make_entry(id="e2"), _make_entry(id="e3")]
        with (
            patch("src.tools.learning_tools._compacted_repo") as mock_compacted,
            patch("src.tools.learning_tools._entry_repo") as mock_entry,
        ):
            mock_compacted.get.return_value = compacted
            mock_entry.list_active.return_value = entries
            from src.tools.learning_tools import get_org_learnings
            result = get_org_learnings("org-001")

        assert result["needs_compaction"] is True
        assert result["prompt_text"] == "old rules"

    def test_no_compaction_when_hash_matches(self, mock_db):
        entries = [_make_entry(id="e1"), _make_entry(id="e2")]
        current_hash = LearningEntryRepository.compute_entry_hash(entries)
        compacted = CompactedLearning(
            org_id="org-001",
            prompt_text="current rules",
            rules=[{"rule": "use COS-SEAFOOD for fish"}],
            entry_hash=current_hash,
            entry_count=2,
        )
        with (
            patch("src.tools.learning_tools._compacted_repo") as mock_compacted,
            patch("src.tools.learning_tools._entry_repo") as mock_entry,
        ):
            mock_compacted.get.return_value = compacted
            mock_entry.list_active.return_value = entries
            from src.tools.learning_tools import get_org_learnings
            result = get_org_learnings("org-001")

        assert result["needs_compaction"] is False
        assert result["prompt_text"] == "current rules"


class TestListActiveLearnings:
    def test_returns_entries_as_dicts(self, mock_db):
        entries = [_make_entry(id="e1"), _make_entry(id="e2")]
        with patch("src.tools.learning_tools._entry_repo") as mock_repo:
            mock_repo.list_active.return_value = entries
            from src.tools.learning_tools import list_active_learnings
            result = list_active_learnings("org-001")

        assert len(result) == 2
        assert result[0]["id"] == "e1"


class TestSaveCompactedLearnings:
    def test_upserts_and_returns_ok(self, mock_db):
        with patch("src.tools.learning_tools._compacted_repo") as mock_repo:
            from src.tools.learning_tools import save_compacted_learnings
            result = save_compacted_learnings(
                org_id="org-001",
                prompt_text="new rules",
                rules=[{"rule": "test"}],
                entry_hash="abc123",
                entry_count=5,
            )

        assert result["status"] == "ok"
        mock_repo.upsert.assert_called_once()


class TestListLearnings:
    def test_returns_filtered_entries(self, mock_db):
        entries = [_make_entry(id="e1"), _make_entry(id="e2")]
        with patch("src.tools.learning_tools._entry_repo") as mock_repo:
            mock_repo.list_entries.return_value = entries
            from src.tools.learning_tools import list_learnings
            result = list_learnings(org_id="org-001", type="category_correction", limit=50)

        assert len(result) == 2
        assert result[0]["id"] == "e1"
        mock_repo.list_entries.assert_called_once_with(
            "org-001", type="category_correction", limit=50
        )

    def test_returns_all_types_when_no_filter(self, mock_db):
        with patch("src.tools.learning_tools._entry_repo") as mock_repo:
            mock_repo.list_entries.return_value = []
            from src.tools.learning_tools import list_learnings
            result = list_learnings(org_id="org-001")

        assert result == []
        mock_repo.list_entries.assert_called_once_with("org-001", type=None, limit=100)


class TestDeactivateLearning:
    def test_deactivates_and_returns_ok(self, mock_db):
        with patch("src.tools.learning_tools._entry_repo") as mock_repo:
            from src.tools.learning_tools import deactivate_learning
            result = deactivate_learning("entry-001")

        assert result["status"] == "ok"
        mock_repo.deactivate.assert_called_once_with("entry-001")
