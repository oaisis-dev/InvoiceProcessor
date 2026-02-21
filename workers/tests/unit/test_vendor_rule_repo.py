from __future__ import annotations

from unittest.mock import MagicMock

from src.repositories.vendor_rule_repo import VendorRuleRepository


def _make_db_mock() -> MagicMock:
    db = MagicMock()
    db.client = MagicMock()
    return db


class TestGetCategoryOverrides:
    def test_returns_overrides_when_rule_found(self) -> None:
        db = _make_db_mock()
        overrides = {
            "COS-SEAFOOD": {"account": 5100, "sub_account": 10},
            "COS-MEAT": {"account": 5100, "sub_account": 20},
        }
        chain = db.client.table.return_value.select.return_value
        chain.eq.return_value.ilike.return_value.eq.return_value.maybe_single.return_value.execute.return_value.data = {
            "category_overrides": overrides,
        }

        repo = VendorRuleRepository(db)
        result = repo.get_category_overrides("org-001", "Sysco")

        assert result == overrides
        db.client.table.assert_called_with("vendor_rules")

    def test_returns_empty_dict_when_no_rule_found(self) -> None:
        db = _make_db_mock()
        chain = db.client.table.return_value.select.return_value
        chain.eq.return_value.ilike.return_value.eq.return_value.maybe_single.return_value.execute.return_value.data = (
            None
        )

        repo = VendorRuleRepository(db)
        result = repo.get_category_overrides("org-001", "Unknown Vendor")

        assert result == {}

    def test_returns_empty_dict_when_overrides_null(self) -> None:
        db = _make_db_mock()
        chain = db.client.table.return_value.select.return_value
        chain.eq.return_value.ilike.return_value.eq.return_value.maybe_single.return_value.execute.return_value.data = {
            "category_overrides": None,
        }

        repo = VendorRuleRepository(db)
        result = repo.get_category_overrides("org-001", "Sysco")

        assert result == {}

    def test_returns_empty_dict_when_overrides_empty(self) -> None:
        db = _make_db_mock()
        chain = db.client.table.return_value.select.return_value
        chain.eq.return_value.ilike.return_value.eq.return_value.maybe_single.return_value.execute.return_value.data = {
            "category_overrides": {},
        }

        repo = VendorRuleRepository(db)
        result = repo.get_category_overrides("org-001", "Sysco")

        assert result == {}

    def test_queries_with_correct_filters(self) -> None:
        db = _make_db_mock()
        chain = db.client.table.return_value.select.return_value
        chain.eq.return_value.ilike.return_value.eq.return_value.maybe_single.return_value.execute.return_value.data = (
            None
        )

        repo = VendorRuleRepository(db)
        repo.get_category_overrides("org-123", "Sysco Foods")

        # Verify the query chain: select → eq(org_id) → ilike(vendor_name) → eq(is_active)
        db.client.table.return_value.select.assert_called_once_with("category_overrides")
        chain.eq.assert_called_once_with("org_id", "org-123")
        chain.eq.return_value.ilike.assert_called_once_with("vendor_name", "Sysco Foods")
        chain.eq.return_value.ilike.return_value.eq.assert_called_once_with("is_active", True)


class TestGetAccountMapping:
    def test_maps_category_overrides_to_account_mapping(self) -> None:
        db = _make_db_mock()
        overrides = {
            "COS-SEAFOOD": {"account": 5100, "sub_account": 10},
            "COS-MEAT": {"account": 5100, "sub_account": 20},
        }
        chain = db.client.table.return_value.select.return_value
        chain.eq.return_value.ilike.return_value.eq.return_value.maybe_single.return_value.execute.return_value.data = {
            "category_overrides": overrides,
        }

        repo = VendorRuleRepository(db)
        result = repo.get_account_mapping("org-001", "Sysco")

        assert result == {
            "COS-SEAFOOD": {"account": 5100, "sub_account": 10},
            "COS-MEAT": {"account": 5100, "sub_account": 20},
        }

    def test_returns_empty_mapping_when_no_rule(self) -> None:
        db = _make_db_mock()
        chain = db.client.table.return_value.select.return_value
        chain.eq.return_value.ilike.return_value.eq.return_value.maybe_single.return_value.execute.return_value.data = (
            None
        )

        repo = VendorRuleRepository(db)
        result = repo.get_account_mapping("org-001", "Unknown")

        assert result == {}

    def test_handles_none_account_values(self) -> None:
        db = _make_db_mock()
        overrides = {
            "COS-SEAFOOD": {"account": 5100, "sub_account": None},
        }
        chain = db.client.table.return_value.select.return_value
        chain.eq.return_value.ilike.return_value.eq.return_value.maybe_single.return_value.execute.return_value.data = {
            "category_overrides": overrides,
        }

        repo = VendorRuleRepository(db)
        result = repo.get_account_mapping("org-001", "Sysco")

        assert result == {"COS-SEAFOOD": {"account": 5100, "sub_account": None}}

    def test_skips_non_dict_category_values(self) -> None:
        db = _make_db_mock()
        overrides = {
            "COS-SEAFOOD": {"account": 5100, "sub_account": 10},
            "INVALID": "not a dict",
            "ALSO-INVALID": 42,
        }
        chain = db.client.table.return_value.select.return_value
        chain.eq.return_value.ilike.return_value.eq.return_value.maybe_single.return_value.execute.return_value.data = {
            "category_overrides": overrides,
        }

        repo = VendorRuleRepository(db)
        result = repo.get_account_mapping("org-001", "Sysco")

        assert result == {"COS-SEAFOOD": {"account": 5100, "sub_account": 10}}
