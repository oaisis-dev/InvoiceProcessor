"""Validate Linear GraphQL query correctness.

Regression tests for two bugs that broke all Linear-dependent automation:
1. PaginationOrderBy enum must use 'updatedAt', not 'priority'
   ('priority' is not a valid PaginationOrderBy value in Linear's schema).
2. $teamId variable type must be ID!, not String!
   (Linear's team() resolver expects an ID scalar).
"""

from __future__ import annotations

import re

import pytest

from src.integrations.linear_client import (
    LIST_TEAM_ISSUES_QUERY,
    CREATE_ISSUE_MUTATION,
    UPDATE_ISSUE_MUTATION,
    LinearClient,
)


class TestListTeamIssuesQuery:
    """Validate the LIST_TEAM_ISSUES_QUERY GraphQL string."""

    def test_team_id_variable_uses_id_type(self) -> None:
        """$teamId must be declared as ID!, not String!.

        Linear's team() field expects an ID scalar. Using String!
        causes a type mismatch error and returns empty results.
        """
        match = re.search(r"\$teamId:\s*(\S+)", LIST_TEAM_ISSUES_QUERY)
        assert match is not None, "$teamId variable not found in query"
        declared_type = match.group(1).rstrip(",")
        assert declared_type == "ID!", (
            f"$teamId must be ID!, got {declared_type}. "
            "Linear's team() resolver requires an ID scalar."
        )

    def test_team_id_variable_is_not_string(self) -> None:
        """Explicit guard: $teamId must never be String or String!."""
        assert "$teamId: String" not in LIST_TEAM_ISSUES_QUERY, (
            "$teamId must not use String type — Linear expects ID!"
        )

    def test_order_by_variable_uses_pagination_order_by_type(self) -> None:
        """$orderBy must be typed PaginationOrderBy (Linear enum)."""
        match = re.search(r"\$orderBy:\s*(\S+)", LIST_TEAM_ISSUES_QUERY)
        assert match is not None, "$orderBy variable not found in query"
        declared_type = match.group(1).rstrip(",")
        assert declared_type == "PaginationOrderBy", (
            f"$orderBy must be PaginationOrderBy, got {declared_type}"
        )

    def test_query_requests_pagination_fields(self) -> None:
        """Query must include pageInfo with hasNextPage and endCursor."""
        assert "hasNextPage" in LIST_TEAM_ISSUES_QUERY
        assert "endCursor" in LIST_TEAM_ISSUES_QUERY

    def test_query_requests_issue_fields(self) -> None:
        """Query must request core issue fields for automation."""
        for field in ["identifier", "title", "state", "assignee", "labels", "updatedAt"]:
            assert field in LIST_TEAM_ISSUES_QUERY, f"Missing field: {field}"


class TestLinearClientDefaults:
    """Validate client defaults prevent the known bugs."""

    def test_default_order_by_is_updated_at(self) -> None:
        """Default order_by must be 'updatedAt', not 'priority'.

        'priority' is not a valid PaginationOrderBy enum value in
        Linear's schema and causes query failures.
        """
        client = LinearClient(api_key="test-key")
        # Inspect the default via the method signature
        import inspect

        sig = inspect.signature(client.list_team_issues)
        order_param = sig.parameters["order_by"]
        assert order_param.default == "updatedAt", (
            f"Default order_by must be 'updatedAt', got '{order_param.default}'. "
            "'priority' is not a valid PaginationOrderBy value."
        )

    def test_order_by_not_priority(self) -> None:
        """Explicit guard: default must never be 'priority'."""
        import inspect

        client = LinearClient(api_key="test-key")
        sig = inspect.signature(client.list_team_issues)
        order_param = sig.parameters["order_by"]
        assert order_param.default != "priority", (
            "Default order_by must not be 'priority' — it is not a valid "
            "PaginationOrderBy enum value in Linear's GraphQL schema."
        )


class TestMutationQueries:
    """Basic structural validation of mutation queries."""

    def test_create_issue_mutation_has_input_variable(self) -> None:
        assert "$input: IssueCreateInput!" in CREATE_ISSUE_MUTATION

    def test_update_issue_mutation_has_id_and_input(self) -> None:
        assert "$id: String!" in UPDATE_ISSUE_MUTATION
        assert "$input: IssueUpdateInput!" in UPDATE_ISSUE_MUTATION
