"""Tests for vendor_tools MCP wrappers."""

from __future__ import annotations

from unittest.mock import patch

import pytest


class TestGetVendorRules:
    def test_returns_overrides_and_mapping(self, mock_db):
        overrides = {"Chicken Breast": "COS-POULTRY", "Salmon Fillet": "COS-SEAFOOD"}
        mapping = {"default_account": "5100", "override_accounts": {"COS-SEAFOOD": "5200"}}
        with patch("src.tools.vendor_tools._repo") as mock_repo:
            mock_repo.get_category_overrides.return_value = overrides
            mock_repo.get_account_mapping.return_value = mapping
            from src.tools.vendor_tools import get_vendor_rules
            result = get_vendor_rules(org_id="org-001", vendor_name="Sysco")

        assert result["category_overrides"] == overrides
        assert result["account_mapping"] == mapping
        mock_repo.get_category_overrides.assert_called_once_with("org-001", "Sysco")
        mock_repo.get_account_mapping.assert_called_once_with("org-001", "Sysco")

    def test_returns_empty_dicts_when_no_rules(self, mock_db):
        with patch("src.tools.vendor_tools._repo") as mock_repo:
            mock_repo.get_category_overrides.return_value = {}
            mock_repo.get_account_mapping.return_value = {}
            from src.tools.vendor_tools import get_vendor_rules
            result = get_vendor_rules(org_id="org-001", vendor_name="Unknown Vendor")

        assert result["category_overrides"] == {}
        assert result["account_mapping"] == {}
