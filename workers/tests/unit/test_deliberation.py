"""Tests for sandman deliberation engine reliability fixes.

Validates that the deliberation engine correctly handles max-turns
configuration and detects max-turns exhaustion errors from Claude CLI.
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

# Add sandman-workspace to path so we can import deliberation
SANDMAN_SCRIPTS = Path.home() / "sandman-workspace" / "scripts"
if str(SANDMAN_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SANDMAN_SCRIPTS))


@pytest.fixture(autouse=True)
def _patch_dotenv():
    """Prevent dotenv from loading real .env during tests."""
    with patch("dotenv.load_dotenv"):
        # Re-import after patching to avoid side effects
        yield


@pytest.fixture()
def deliberation_module():
    """Import deliberation module with dotenv patched."""
    with patch("dotenv.load_dotenv"):
        if "deliberation" in sys.modules:
            del sys.modules["deliberation"]
        import deliberation
        return deliberation


class TestCallClaude:
    """Tests for _call_claude — the core CLI wrapper."""

    def test_max_turns_passed_to_cli(self, deliberation_module):
        """--max-turns flag uses the provided value, not hardcoded 1."""
        with patch("subprocess.run") as mock_run:
            mock_run.return_value = MagicMock(
                returncode=0,
                stdout="Agent response text",
                stderr="",
            )
            deliberation_module._call_claude("test prompt", max_turns=5)

            cmd = mock_run.call_args[0][0]
            assert "--max-turns" in cmd
            turns_idx = cmd.index("--max-turns")
            assert cmd[turns_idx + 1] == "5"

    def test_default_max_turns_is_5(self, deliberation_module):
        """Default max_turns should be 5, not 1."""
        with patch("subprocess.run") as mock_run:
            mock_run.return_value = MagicMock(
                returncode=0,
                stdout="Agent response text",
                stderr="",
            )
            deliberation_module._call_claude("test prompt")

            cmd = mock_run.call_args[0][0]
            turns_idx = cmd.index("--max-turns")
            assert cmd[turns_idx + 1] == "5"

    def test_max_turns_error_detected(self, deliberation_module):
        """'Error: Reached max turns' output should return None, not the error string."""
        with patch("subprocess.run") as mock_run:
            mock_run.return_value = MagicMock(
                returncode=0,
                stdout="Error: Reached max turns (1)",
                stderr="",
            )
            result = deliberation_module._call_claude("test prompt", max_turns=1)
            assert result is None

    def test_max_turns_error_with_higher_limit(self, deliberation_module):
        """Max turns error should be caught regardless of the turn limit."""
        with patch("subprocess.run") as mock_run:
            mock_run.return_value = MagicMock(
                returncode=0,
                stdout="Error: Reached max turns (5)",
                stderr="",
            )
            result = deliberation_module._call_claude("test prompt", max_turns=5)
            assert result is None

    def test_successful_response_returned(self, deliberation_module):
        """Normal text response should be returned as-is."""
        with patch("subprocess.run") as mock_run:
            mock_run.return_value = MagicMock(
                returncode=0,
                stdout="  This is a valid agent assessment.\n",
                stderr="",
            )
            result = deliberation_module._call_claude("test prompt")
            assert result == "This is a valid agent assessment."

    def test_timeout_returns_none(self, deliberation_module):
        """Subprocess timeout should return None, not raise."""
        with patch("subprocess.run") as mock_run:
            mock_run.side_effect = subprocess.TimeoutExpired(cmd="claude", timeout=180)
            result = deliberation_module._call_claude("test prompt", timeout=180)
            assert result is None

    def test_cli_not_found_returns_none(self, deliberation_module):
        """Missing claude binary should return None, not raise."""
        with patch("subprocess.run") as mock_run:
            mock_run.side_effect = FileNotFoundError("claude not found")
            result = deliberation_module._call_claude("test prompt")
            assert result is None

    def test_nonzero_exit_returns_none(self, deliberation_module):
        """Non-zero exit code should return None."""
        with patch("subprocess.run") as mock_run:
            mock_run.return_value = MagicMock(
                returncode=1,
                stdout="",
                stderr="Some error",
            )
            result = deliberation_module._call_claude("test prompt")
            assert result is None

    def test_empty_output_returns_none(self, deliberation_module):
        """Empty stdout should return None."""
        with patch("subprocess.run") as mock_run:
            mock_run.return_value = MagicMock(
                returncode=0,
                stdout="   ",
                stderr="",
            )
            result = deliberation_module._call_claude("test prompt")
            assert result is None

    def test_custom_max_turns_value(self, deliberation_module):
        """Caller can override max_turns to any value."""
        with patch("subprocess.run") as mock_run:
            mock_run.return_value = MagicMock(
                returncode=0,
                stdout="Response",
                stderr="",
            )
            deliberation_module._call_claude("test", max_turns=10)

            cmd = mock_run.call_args[0][0]
            turns_idx = cmd.index("--max-turns")
            assert cmd[turns_idx + 1] == "10"


class TestConstants:
    """Verify the deliberation engine constants are correctly set."""

    def test_contribution_max_turns_above_one(self, deliberation_module):
        """CONTRIBUTION_MAX_TURNS must be > 1 to avoid max-turns failures."""
        assert deliberation_module.CONTRIBUTION_MAX_TURNS > 1

    def test_synthesis_max_turns_above_one(self, deliberation_module):
        """SYNTHESIS_MAX_TURNS must be > 1 to avoid max-turns failures."""
        assert deliberation_module.SYNTHESIS_MAX_TURNS > 1

    def test_contribution_max_turns_is_5(self, deliberation_module):
        """CONTRIBUTION_MAX_TURNS should be 5 (the fix value)."""
        assert deliberation_module.CONTRIBUTION_MAX_TURNS == 5

    def test_synthesis_max_turns_is_5(self, deliberation_module):
        """SYNTHESIS_MAX_TURNS should be 5 (the fix value)."""
        assert deliberation_module.SYNTHESIS_MAX_TURNS == 5


class TestContribute:
    """Tests for the contribute() function prompt construction."""

    def test_contribution_prompt_includes_no_tool_guard(self, deliberation_module):
        """Contribution prompts must instruct agents not to use tools."""
        session = {
            "session_id": "test-session",
            "type": "NIGHTLY_ENGINEERING",
            "topic": "Test",
            "participants": ["test-agent"],
            "context": {},
            "contributions": [],
            "past_sessions": [],
            "injections": [],
            "status": "convened",
        }

        with patch.object(deliberation_module, "_load_soul", return_value="Test agent soul"):
            with patch.object(deliberation_module, "_call_claude", return_value="Test response") as mock_claude:
                with patch.object(deliberation_module, "_save_session"):
                    deliberation_module.contribute(session)

                    prompt = mock_claude.call_args[0][0]
                    assert "do not read files" in prompt.lower()

    def test_contribution_uses_contribution_max_turns(self, deliberation_module):
        """contribute() must pass CONTRIBUTION_MAX_TURNS to _call_claude."""
        session = {
            "session_id": "test-session",
            "type": "NIGHTLY_ENGINEERING",
            "topic": "Test",
            "participants": ["test-agent"],
            "context": {},
            "contributions": [],
            "past_sessions": [],
            "injections": [],
            "status": "convened",
        }

        with patch.object(deliberation_module, "_load_soul", return_value="Test agent soul"):
            with patch.object(deliberation_module, "_call_claude", return_value="Test response") as mock_claude:
                with patch.object(deliberation_module, "_save_session"):
                    deliberation_module.contribute(session)

                    kwargs = mock_claude.call_args[1]
                    assert kwargs["max_turns"] == deliberation_module.CONTRIBUTION_MAX_TURNS


class TestSynthesize:
    """Tests for the synthesize() function prompt construction."""

    def test_synthesis_prompt_includes_no_tool_guard(self, deliberation_module):
        """Synthesis prompt must instruct Sandman not to use tools."""
        session = {
            "session_id": "test-session",
            "type": "NIGHTLY_ENGINEERING",
            "topic": "Test",
            "participants": ["test-agent"],
            "context": {},
            "contributions": [
                {
                    "agent_id": "test-agent",
                    "assessment": "Test assessment",
                }
            ],
            "past_sessions": [],
            "injections": [],
            "synthesis": None,
            "status": "synthesizing",
        }

        synth_json = json.dumps({
            "summary": "Test synthesis",
            "conflicts_resolved": [],
            "execution_plan": [],
        })
        response = f"```json\n{synth_json}\n```"

        with patch.object(deliberation_module, "_call_claude", return_value=response) as mock_claude:
            with patch.object(deliberation_module, "_save_session"):
                deliberation_module.synthesize(session)

                prompt = mock_claude.call_args[0][0]
                assert "do not read files" in prompt.lower()

    def test_synthesis_uses_synthesis_max_turns(self, deliberation_module):
        """synthesize() must pass SYNTHESIS_MAX_TURNS to _call_claude."""
        session = {
            "session_id": "test-session",
            "type": "NIGHTLY_ENGINEERING",
            "topic": "Test",
            "participants": ["test-agent"],
            "context": {},
            "contributions": [{"agent_id": "test-agent", "assessment": "Test"}],
            "past_sessions": [],
            "injections": [],
            "synthesis": None,
            "status": "synthesizing",
        }

        synth_json = json.dumps({
            "summary": "Test",
            "conflicts_resolved": [],
            "execution_plan": [],
        })
        response = f"```json\n{synth_json}\n```"

        with patch.object(deliberation_module, "_call_claude", return_value=response) as mock_claude:
            with patch.object(deliberation_module, "_save_session"):
                deliberation_module.synthesize(session)

                kwargs = mock_claude.call_args[1]
                assert kwargs["max_turns"] == deliberation_module.SYNTHESIS_MAX_TURNS
