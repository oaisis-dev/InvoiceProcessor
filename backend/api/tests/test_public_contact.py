"""Tests for the public contact form endpoint."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any
from unittest.mock import AsyncMock, MagicMock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from src.routes.public.contact import router

# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@dataclass
class FakeAdminContainer:
    contact_request: Any
    platform_settings: Any


@dataclass
class FakeContainer:
    admin: FakeAdminContainer
    email_sender: Any


def _make_app(container: FakeContainer) -> FastAPI:
    app = FastAPI()
    app.state.container = container
    app.include_router(router, prefix="/api/public")
    return app


def _make_container(
    *,
    created_record: dict[str, Any] | None = None,
    setting: dict[str, Any] | None = None,
    email_sender: Any | None = None,
) -> FakeContainer:
    contact_repo = MagicMock()
    contact_repo.create.return_value = created_record or {"id": "fake-uuid"}

    settings_repo = MagicMock()
    settings_repo.get_by_key.return_value = setting

    if email_sender is None:
        email_sender = AsyncMock()

    return FakeContainer(
        admin=FakeAdminContainer(
            contact_request=contact_repo,
            platform_settings=settings_repo,
        ),
        email_sender=email_sender,
    )


VALID_BODY = {
    "name": "Jane Doe",
    "business_name": "Acme Inc",
    "email": "jane@acme.com",
    "message": "Interested in a demo",
    "demo_requested": True,
}


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------


class TestSubmitContact:
    """POST /api/public/contact."""

    def test_happy_path(self) -> None:
        container = _make_container(
            created_record={"id": "abc-123"},
            setting={"key": "contact_notification_email", "value": "admin@test.com"},
        )
        client = TestClient(_make_app(container))

        resp = client.post("/api/public/contact", json=VALID_BODY)

        assert resp.status_code == 200
        data = resp.json()
        assert data["ok"] is True
        assert data["id"] == "abc-123"

        # Verify DB insert
        container.admin.contact_request.create.assert_called_once()
        call_kw = container.admin.contact_request.create.call_args.kwargs
        assert call_kw["name"] == "Jane Doe"
        assert call_kw["business_name"] == "Acme Inc"
        assert call_kw["email"] == "jane@acme.com"
        assert call_kw["demo_requested"] is True

        # Verify email sent
        container.email_sender.send.assert_called_once()
        msg = container.email_sender.send.call_args[0][0]
        assert msg.to_email == "admin@test.com"
        assert "Demo Request" in msg.subject
        assert msg.reply_to == "jane@acme.com"

    def test_missing_name_returns_400(self) -> None:
        container = _make_container()
        client = TestClient(_make_app(container))

        body = {**VALID_BODY, "name": "   "}
        resp = client.post("/api/public/contact", json=body)

        assert resp.status_code == 400
        assert "Name and business name" in resp.json()["detail"]

    def test_missing_business_name_returns_400(self) -> None:
        container = _make_container()
        client = TestClient(_make_app(container))

        body = {**VALID_BODY, "business_name": ""}
        resp = client.post("/api/public/contact", json=body)

        assert resp.status_code == 400

    def test_invalid_email_returns_400(self) -> None:
        container = _make_container()
        client = TestClient(_make_app(container))

        body = {**VALID_BODY, "email": "not-an-email"}
        resp = client.post("/api/public/contact", json=body)

        assert resp.status_code == 400
        assert "valid email" in resp.json()["detail"]

    def test_missing_required_fields_returns_422(self) -> None:
        container = _make_container()
        client = TestClient(_make_app(container))

        resp = client.post("/api/public/contact", json={})

        assert resp.status_code == 422

    def test_email_failure_does_not_fail_request(self) -> None:
        email_sender = AsyncMock()
        email_sender.send.side_effect = RuntimeError("SMTP down")
        container = _make_container(
            created_record={"id": "def-456"},
            setting={"key": "contact_notification_email", "value": "admin@test.com"},
            email_sender=email_sender,
        )
        client = TestClient(_make_app(container))

        resp = client.post("/api/public/contact", json=VALID_BODY)

        assert resp.status_code == 200
        assert resp.json()["ok"] is True
        # DB insert still happened
        container.admin.contact_request.create.assert_called_once()

    def test_no_notification_email_skips_send(self) -> None:
        container = _make_container(setting=None)
        client = TestClient(_make_app(container))

        resp = client.post("/api/public/contact", json=VALID_BODY)

        assert resp.status_code == 200
        container.email_sender.send.assert_not_called()

    def test_contact_subject_without_demo(self) -> None:
        container = _make_container(
            setting={"key": "contact_notification_email", "value": "admin@test.com"},
        )
        client = TestClient(_make_app(container))

        body = {**VALID_BODY, "demo_requested": False}
        resp = client.post("/api/public/contact", json=body)

        assert resp.status_code == 200
        msg = container.email_sender.send.call_args[0][0]
        assert "Contact from" in msg.subject
        assert "Demo Request" not in msg.subject

    def test_message_truncated_to_5000(self) -> None:
        container = _make_container()
        client = TestClient(_make_app(container))

        body = {**VALID_BODY, "message": "x" * 10000}
        resp = client.post("/api/public/contact", json=body)

        assert resp.status_code == 200
        call_kw = container.admin.contact_request.create.call_args.kwargs
        assert len(call_kw["message"]) == 5000
