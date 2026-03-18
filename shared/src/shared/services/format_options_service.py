"""Business logic for format_options — read-only for org users."""

from __future__ import annotations

from shared.models import FormatOption
from shared.repositories.format_options_repo import FormatOptionsRepository


class FormatOptionsService:
    def __init__(self, repo: FormatOptionsRepository) -> None:
        self._repo = repo

    def list_by_key(self, setting_key: str) -> list[FormatOption]:
        return self._repo.list_by_setting_key(setting_key)

    def list_all(self) -> list[FormatOption]:
        return self._repo.list_all_active()

    def get_grouped(self) -> dict[str, list[FormatOption]]:
        """Return all active format options grouped by setting_key."""
        all_options = self._repo.list_all_active()
        grouped: dict[str, list[FormatOption]] = {}
        for opt in all_options:
            grouped.setdefault(opt.setting_key, []).append(opt)
        return grouped
