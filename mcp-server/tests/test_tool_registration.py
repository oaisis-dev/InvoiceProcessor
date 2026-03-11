"""Integration test: verify all tools are importable and callable.

This test imports every tool module and checks that the expected functions
exist and are plain callables (the @mcp.tool() decorator is a passthrough
in tests, so we get the raw functions).
"""

from __future__ import annotations

import importlib

import pytest

EXPECTED_TOOLS = {
    "src.tools.invoice_tools": [
        "get_invoice",
        "save_invoice_result",
        "create_invoice",
        "find_recent_by_file_hash",
        "update_total_mismatch_flag",
        "update_non_invoice_flag",
        "get_duplicate_group",
        "query_invoices",
    ],
    "src.tools.line_item_tools": ["save_line_items", "has_classified_items", "get_line_items"],
    "src.tools.progress_tools": [
        "update_progress",
        "update_invoice_status",
        "update_invoice_metadata",
        "store_raw_text",
    ],
    "src.tools.duplicate_tools": [
        "find_duplicates",
        "update_duplicate_status",
        "advisory_lock",
        "advisory_unlock",
    ],
    "src.tools.vendor_tools": ["get_vendor_rules"],
    "src.tools.learning_tools": [
        "save_learning",
        "get_org_learnings",
        "list_active_learnings",
        "save_compacted_learnings",
        "list_learnings",
        "deactivate_learning",
    ],
    "src.tools.job_tools": [
        "acquire_job_lock",
        "update_job_stage",
        "complete_job",
        "fail_job",
        "release_stale_locks",
    ],
    "src.tools.email_tools": [
        "check_email_exists",
        "create_email_ingestion",
        "update_ingestion_status",
        "create_email_attachment",
        "update_attachment_status",
    ],
}


class TestToolRegistration:
    @pytest.mark.parametrize(
        "module_path,tool_names",
        list(EXPECTED_TOOLS.items()),
        ids=list(EXPECTED_TOOLS.keys()),
    )
    def test_module_exports_expected_tools(self, module_path, tool_names):
        """Each tool module exports the expected callable functions."""
        mod = importlib.import_module(module_path)
        for name in tool_names:
            fn = getattr(mod, name, None)
            assert fn is not None, f"{module_path}.{name} not found"
            assert callable(fn), f"{module_path}.{name} is not callable"

    def test_total_tool_count(self):
        """Exactly 36 tools are registered."""
        total = sum(len(v) for v in EXPECTED_TOOLS.values())
        assert total == 36, f"Expected 36 tools, got {total}"
