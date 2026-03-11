"""Shared fixtures for MCP server tests.

We inject a fake ``src.main`` and ``src.config`` module into ``sys.modules``
*before* any tool module is imported, so tool-level
``from src.main import db, mcp`` resolves to our mocks without triggering
the real Settings / Supabase init.
"""

from __future__ import annotations

import os
import sys
import types
from pathlib import Path
from unittest.mock import MagicMock

import pytest

# ---------------------------------------------------------------------------
# Resolve real package paths so Python can find src.tools.* on disk
# ---------------------------------------------------------------------------
_mcp_server_root = Path(__file__).resolve().parent.parent  # mcp-server/
_src_dir = _mcp_server_root / "src"
_tools_dir = _src_dir / "tools"

# Add mcp-server/ to sys.path so "src" is importable
if str(_mcp_server_root) not in sys.path:
    sys.path.insert(0, str(_mcp_server_root))

# ---------------------------------------------------------------------------
# Build a fake src.main module and register it before tool modules load.
# ---------------------------------------------------------------------------
_mock_db = MagicMock()
_mock_db.client = MagicMock()

_mock_mcp = MagicMock()
# Make @mcp.tool() a passthrough decorator so the real function is preserved
_mock_mcp.tool.return_value = lambda fn: fn

_fake_main = types.ModuleType("src.main")
_fake_main.db = _mock_db  # type: ignore[attr-defined]
_fake_main.mcp = _mock_mcp  # type: ignore[attr-defined]

# Fake src.config so pydantic-settings doesn't require env vars
_fake_config = types.ModuleType("src.config")
_fake_settings = MagicMock()
_fake_settings.supabase_url = "http://fake"
_fake_settings.supabase_service_role_key = "fake-key"
_fake_settings.log_level = "WARNING"
_fake_settings.port = 8080
_fake_config.settings = _fake_settings  # type: ignore[attr-defined]

# Register the "src" package with real __path__ so submodule discovery works
if "src" not in sys.modules:
    _fake_src = types.ModuleType("src")
    _fake_src.__path__ = [str(_src_dir)]  # type: ignore[attr-defined]
    sys.modules["src"] = _fake_src
else:
    sys.modules["src"].__path__ = [str(_src_dir)]  # type: ignore[attr-defined]

if "src.tools" not in sys.modules:
    _fake_tools = types.ModuleType("src.tools")
    _fake_tools.__path__ = [str(_tools_dir)]  # type: ignore[attr-defined]
    sys.modules["src.tools"] = _fake_tools
else:
    sys.modules["src.tools"].__path__ = [str(_tools_dir)]  # type: ignore[attr-defined]

# Intercept src.main and src.config so they never get imported for real
sys.modules["src.config"] = _fake_config
sys.modules["src.main"] = _fake_main


@pytest.fixture
def mock_db():
    """Return the shared mock db and reset call history."""
    _mock_db.reset_mock()
    _mock_db.client.reset_mock()
    return _mock_db
