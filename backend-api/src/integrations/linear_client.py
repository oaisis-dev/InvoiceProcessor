"""Linear GraphQL API client for issue querying and automation.

Supports task routing, sprint tracking, guardrail monitoring, and issue
creation against the Linear GraphQL API.
"""

from __future__ import annotations

import logging
import os
from typing import Any

import httpx

logger = logging.getLogger("sandman.linear_client")

LINEAR_API_URL = "https://api.linear.app/graphql"

# ---------------------------------------------------------------------------
# GraphQL query definitions
# ---------------------------------------------------------------------------

LIST_TEAM_ISSUES_QUERY = """
query ListTeamIssues(
    $teamId: ID!,
    $first: Int,
    $after: String,
    $orderBy: PaginationOrderBy
) {
    team(id: $teamId) {
        id
        name
        issues(first: $first, after: $after, orderBy: $orderBy) {
            pageInfo {
                hasNextPage
                endCursor
            }
            nodes {
                id
                identifier
                title
                state {
                    id
                    name
                    type
                }
                assignee {
                    id
                    name
                }
                labels {
                    nodes {
                        id
                        name
                    }
                }
                priority
                updatedAt
                createdAt
            }
        }
    }
}
"""

CREATE_ISSUE_MUTATION = """
mutation CreateIssue($input: IssueCreateInput!) {
    issueCreate(input: $input) {
        success
        issue {
            id
            identifier
            title
            url
        }
    }
}
"""

UPDATE_ISSUE_MUTATION = """
mutation UpdateIssue($id: String!, $input: IssueUpdateInput!) {
    issueUpdate(id: $id, input: $input) {
        success
        issue {
            id
            identifier
            title
            state {
                id
                name
            }
        }
    }
}
"""

# ---------------------------------------------------------------------------
# Client
# ---------------------------------------------------------------------------


class LinearClient:
    """Thin wrapper around Linear's GraphQL API."""

    def __init__(self, api_key: str | None = None) -> None:
        self._api_key = api_key or os.environ.get("LINEAR_API_KEY", "")
        if not self._api_key:
            logger.warning("LINEAR_API_KEY not set — Linear calls will fail")

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": self._api_key,
            "Content-Type": "application/json",
        }

    async def _execute(
        self,
        query: str,
        variables: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Execute a GraphQL query against Linear."""
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.post(
                LINEAR_API_URL,
                json={"query": query, "variables": variables or {}},
                headers=self._headers(),
            )
            response.raise_for_status()
            payload = response.json()
            if "errors" in payload:
                logger.error("Linear GraphQL errors: %s", payload["errors"])
                raise LinearGraphQLError(payload["errors"])
            return payload.get("data", {})

    async def list_team_issues(
        self,
        team_id: str,
        *,
        first: int = 50,
        after: str | None = None,
        order_by: str = "updatedAt",
    ) -> dict[str, Any]:
        """Fetch paginated issues for a team."""
        variables: dict[str, Any] = {
            "teamId": team_id,
            "first": first,
            "orderBy": order_by,
        }
        if after is not None:
            variables["after"] = after
        return await self._execute(LIST_TEAM_ISSUES_QUERY, variables)

    async def create_issue(
        self,
        team_id: str,
        title: str,
        *,
        description: str | None = None,
        state_id: str | None = None,
        assignee_id: str | None = None,
        label_ids: list[str] | None = None,
        priority: int | None = None,
    ) -> dict[str, Any]:
        """Create a new issue in Linear."""
        input_data: dict[str, Any] = {"teamId": team_id, "title": title}
        if description is not None:
            input_data["description"] = description
        if state_id is not None:
            input_data["stateId"] = state_id
        if assignee_id is not None:
            input_data["assigneeId"] = assignee_id
        if label_ids is not None:
            input_data["labelIds"] = label_ids
        if priority is not None:
            input_data["priority"] = priority
        return await self._execute(CREATE_ISSUE_MUTATION, {"input": input_data})

    async def update_issue(
        self,
        issue_id: str,
        *,
        state_id: str | None = None,
        assignee_id: str | None = None,
        label_ids: list[str] | None = None,
        title: str | None = None,
    ) -> dict[str, Any]:
        """Update an existing issue."""
        input_data: dict[str, Any] = {}
        if state_id is not None:
            input_data["stateId"] = state_id
        if assignee_id is not None:
            input_data["assigneeId"] = assignee_id
        if label_ids is not None:
            input_data["labelIds"] = label_ids
        if title is not None:
            input_data["title"] = title
        return await self._execute(
            UPDATE_ISSUE_MUTATION, {"id": issue_id, "input": input_data}
        )


class LinearGraphQLError(Exception):
    """Raised when Linear returns GraphQL-level errors."""

    def __init__(self, errors: list[dict[str, Any]]) -> None:
        self.errors = errors
        messages = "; ".join(e.get("message", str(e)) for e in errors)
        super().__init__(f"Linear GraphQL error: {messages}")
