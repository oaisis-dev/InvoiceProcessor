from __future__ import annotations

from unittest.mock import MagicMock

from src.vendors.account_mapping import AccountMapper


def _make_mapper(mapping: dict[str, dict[str, int]] | None = None) -> AccountMapper:
    repo = MagicMock()
    repo.get_account_mapping.return_value = mapping or {}
    return AccountMapper(repo)


class TestAccountMapper:
    def test_mapping_applies_account_and_sub_account(self) -> None:
        mapping = {
            "COS-SEAFOOD": {"account": 5100, "sub_account": 10},
            "COS-MEAT": {"account": 5200, "sub_account": 20},
        }
        mapper = _make_mapper(mapping)

        items = [
            {"description": "Salmon", "category": "COS-SEAFOOD"},
            {"description": "Steak", "category": "COS-MEAT"},
        ]

        result = mapper.apply_mapping(items, "org-001", "Acme Corp")

        assert result[0]["account"] == 5100
        assert result[0]["sub_account"] == 10
        assert result[1]["account"] == 5200
        assert result[1]["sub_account"] == 20

    def test_no_rules_returns_items_unchanged(self) -> None:
        mapper = _make_mapper({})

        items = [
            {"description": "Salmon", "category": "COS-SEAFOOD"},
        ]

        result = mapper.apply_mapping(items, "org-001", "Acme Corp")
        assert "account" not in result[0]

    def test_partial_match_sets_none_for_unmatched(self) -> None:
        mapping = {
            "COS-SEAFOOD": {"account": 5100, "sub_account": 10},
        }
        mapper = _make_mapper(mapping)

        items = [
            {"description": "Salmon", "category": "COS-SEAFOOD"},
            {"description": "Unknown", "category": "MISC EXPENSES"},
        ]

        result = mapper.apply_mapping(items, "org-001", "Acme Corp")

        assert result[0]["account"] == 5100
        assert result[1]["account"] is None
        assert result[1]["sub_account"] is None

    def test_item_without_category_gets_null_accounts(self) -> None:
        mapping = {"COS-SEAFOOD": {"account": 5100, "sub_account": 10}}
        mapper = _make_mapper(mapping)
        items = [{"description": "Mystery Item", "category": None}]

        result = mapper.apply_mapping(items, "org-001", "Sysco")

        assert result[0]["account"] is None
        assert result[0]["sub_account"] is None

    def test_item_missing_category_key_gets_null_accounts(self) -> None:
        mapping = {"COS-SEAFOOD": {"account": 5100, "sub_account": 10}}
        mapper = _make_mapper(mapping)
        items = [{"description": "No category key"}]

        result = mapper.apply_mapping(items, "org-001", "Sysco")

        assert result[0]["account"] is None
        assert result[0]["sub_account"] is None

    def test_passes_correct_args_to_repo(self) -> None:
        repo = MagicMock()
        repo.get_account_mapping.return_value = {}
        mapper = AccountMapper(repo)

        mapper.apply_mapping([], "org-abc", "Acme Corp")

        repo.get_account_mapping.assert_called_once_with("org-abc", "Acme Corp")
