from __future__ import annotations

from unittest.mock import MagicMock

from src.pipeline.progress import ProgressTracker


class TestProgressTracker:
    def _make_repo_mock(self) -> MagicMock:
        repo = MagicMock()
        return repo

    def test_initial_progress_is_zero(self) -> None:
        repo = self._make_repo_mock()
        tracker = ProgressTracker(repo)
        assert tracker.current == 0

    def test_advance_updates_progress(self) -> None:
        repo = self._make_repo_mock()
        tracker = ProgressTracker(repo)
        tracker.advance("inv-001", 30)

        assert tracker.current == 30
        repo.update_progress.assert_called_once_with("inv-001", 30)

    def test_advance_accumulates(self) -> None:
        repo = self._make_repo_mock()
        tracker = ProgressTracker(repo)
        tracker.advance("inv-001", 30)
        tracker.advance("inv-001", 25)

        assert tracker.current == 55

    def test_advance_caps_at_100(self) -> None:
        repo = self._make_repo_mock()
        tracker = ProgressTracker(repo)
        tracker.advance("inv-001", 80)
        tracker.advance("inv-001", 30)

        assert tracker.current == 100

    def test_complete_sets_100(self) -> None:
        repo = self._make_repo_mock()
        tracker = ProgressTracker(repo)
        tracker.advance("inv-001", 50)
        tracker.complete("inv-001")

        assert tracker.current == 100
        repo.update_progress.assert_called_with("inv-001", 100)
