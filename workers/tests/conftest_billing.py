"""Pytest fixtures for Stripe and Clerk webhook mocking.

Provides deterministic webhook payloads, signature generators, and stub
services for testing the OAI-81 Single-Location Demo Sign-Up Flow.

Usage:
    These fixtures are auto-discovered by pytest when this file is in the
    tests/ directory alongside conftest.py.  Import or use by name in any
    test module under workers/tests/.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import time
from dataclasses import dataclass, field
from typing import Any
from unittest.mock import AsyncMock, MagicMock

import pytest

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

STRIPE_WEBHOOK_SECRET = "whsec_test_secret_for_pytest"
CLERK_WEBHOOK_SECRET = "whsec_clerk_test_secret_for_pytest"

DEMO_INVOICE_LIMIT = 10
DEMO_EXPORT_LIMIT = 10

# ---------------------------------------------------------------------------
# Data factories
# ---------------------------------------------------------------------------


@dataclass
class OrgFixture:
    """Lightweight organization record for billing tests."""

    id: str = "org-billing-test-001"
    name: str = "Test Restaurant"
    slug: str = "test-restaurant"
    plan: str = "demo"
    invoice_count: int = 0
    master_export_count: int = 0
    stripe_customer_id: str | None = None
    stripe_subscription_id: str | None = None
    stripe_subscription_status: str | None = None
    settings: dict[str, Any] = field(default_factory=dict)


@dataclass
class UserFixture:
    """Lightweight user record for webhook tests."""

    id: str = "user-billing-test-001"
    org_id: str = "org-billing-test-001"
    email: str = "chef@testrestaurant.com"
    display_name: str = "Test Chef"
    clerk_dev_id: str | None = None
    clerk_prod_id: str | None = None
    external_id: str | None = None
    role: str = "admin"
    is_active: bool = True


# ---------------------------------------------------------------------------
# Organization fixtures
# ---------------------------------------------------------------------------


@pytest.fixture
def demo_org() -> OrgFixture:
    """Fresh demo org with zero usage."""
    return OrgFixture()


@pytest.fixture
def paid_org() -> OrgFixture:
    """Paid org with Stripe fields populated."""
    return OrgFixture(
        id="org-paid-test-001",
        name="Paid Restaurant",
        slug="paid-restaurant",
        plan="paid",
        invoice_count=25,
        master_export_count=12,
        stripe_customer_id="cus_test_abc123",
        stripe_subscription_id="sub_test_xyz789",
        stripe_subscription_status="active",
    )


@pytest.fixture
def demo_org_at_invoice_limit() -> OrgFixture:
    """Demo org that has hit the invoice upload limit."""
    return OrgFixture(
        id="org-limit-test-001",
        plan="demo",
        invoice_count=DEMO_INVOICE_LIMIT,
        master_export_count=3,
    )


@pytest.fixture
def demo_org_at_export_limit() -> OrgFixture:
    """Demo org that has hit the master export limit."""
    return OrgFixture(
        id="org-limit-test-002",
        plan="demo",
        invoice_count=5,
        master_export_count=DEMO_EXPORT_LIMIT,
    )


@pytest.fixture
def demo_org_at_both_limits() -> OrgFixture:
    """Demo org that has hit both limits."""
    return OrgFixture(
        id="org-limit-test-003",
        plan="demo",
        invoice_count=DEMO_INVOICE_LIMIT,
        master_export_count=DEMO_EXPORT_LIMIT,
    )


# ---------------------------------------------------------------------------
# Stripe payload factories
# ---------------------------------------------------------------------------


def _make_stripe_event(
    event_type: str,
    data_object: dict[str, Any],
    event_id: str = "evt_test_001",
) -> dict[str, Any]:
    """Build a Stripe webhook event envelope."""
    return {
        "id": event_id,
        "object": "event",
        "api_version": "2024-12-18.acacia",
        "created": int(time.time()),
        "type": event_type,
        "data": {"object": data_object},
        "livemode": False,
        "pending_webhooks": 1,
        "request": {"id": "req_test_001", "idempotency_key": None},
    }


@pytest.fixture
def stripe_checkout_completed_payload() -> dict[str, Any]:
    """Valid `checkout.session.completed` event for demo -> paid upgrade."""
    return _make_stripe_event(
        event_type="checkout.session.completed",
        data_object={
            "id": "cs_test_checkout_001",
            "object": "checkout.session",
            "customer": "cus_test_abc123",
            "subscription": "sub_test_xyz789",
            "mode": "subscription",
            "payment_status": "paid",
            "status": "complete",
            "metadata": {"org_id": "org-billing-test-001"},
            "client_reference_id": "org-billing-test-001",
            "amount_total": 10000,  # $100.00
            "currency": "usd",
        },
        event_id="evt_checkout_completed_001",
    )


@pytest.fixture
def stripe_subscription_updated_payload() -> dict[str, Any]:
    """Valid `customer.subscription.updated` event (active status)."""
    return _make_stripe_event(
        event_type="customer.subscription.updated",
        data_object={
            "id": "sub_test_xyz789",
            "object": "subscription",
            "customer": "cus_test_abc123",
            "status": "active",
            "current_period_start": int(time.time()),
            "current_period_end": int(time.time()) + 30 * 86400,
            "items": {
                "data": [
                    {
                        "id": "si_test_001",
                        "price": {
                            "id": "price_test_monthly",
                            "unit_amount": 10000,
                            "currency": "usd",
                            "recurring": {"interval": "month"},
                        },
                    }
                ]
            },
            "metadata": {"org_id": "org-billing-test-001"},
        },
        event_id="evt_subscription_updated_001",
    )


@pytest.fixture
def stripe_subscription_deleted_payload() -> dict[str, Any]:
    """Valid `customer.subscription.deleted` event (cancellation)."""
    return _make_stripe_event(
        event_type="customer.subscription.deleted",
        data_object={
            "id": "sub_test_xyz789",
            "object": "subscription",
            "customer": "cus_test_abc123",
            "status": "canceled",
            "canceled_at": int(time.time()),
            "metadata": {"org_id": "org-billing-test-001"},
        },
        event_id="evt_subscription_deleted_001",
    )


@pytest.fixture
def stripe_subscription_past_due_payload() -> dict[str, Any]:
    """Valid `customer.subscription.updated` event with past_due status."""
    return _make_stripe_event(
        event_type="customer.subscription.updated",
        data_object={
            "id": "sub_test_xyz789",
            "object": "subscription",
            "customer": "cus_test_abc123",
            "status": "past_due",
            "metadata": {"org_id": "org-billing-test-001"},
        },
        event_id="evt_subscription_past_due_001",
    )


# ---------------------------------------------------------------------------
# Stripe signature helper
# ---------------------------------------------------------------------------


def generate_stripe_signature(
    payload: bytes,
    secret: str = STRIPE_WEBHOOK_SECRET,
    timestamp: int | None = None,
) -> str:
    """Generate a valid Stripe-Signature header value for testing.

    Follows Stripe's v1 signing scheme:
    `t=<timestamp>,v1=<hmac_sha256(timestamp.payload, secret)>`
    """
    ts = timestamp or int(time.time())
    signed_payload = f"{ts}.".encode() + payload
    signature = hmac.new(
        secret.encode("utf-8"),
        signed_payload,
        hashlib.sha256,
    ).hexdigest()
    return f"t={ts},v1={signature}"


@pytest.fixture
def stripe_signature_factory():
    """Factory fixture that generates Stripe webhook signatures.

    Usage in tests:
        sig = stripe_signature_factory(json.dumps(payload).encode())
        headers = {"Stripe-Signature": sig}
    """
    def _factory(
        payload: bytes,
        secret: str = STRIPE_WEBHOOK_SECRET,
        timestamp: int | None = None,
    ) -> str:
        return generate_stripe_signature(payload, secret, timestamp)

    return _factory


# ---------------------------------------------------------------------------
# Clerk payload factories
# ---------------------------------------------------------------------------


def _make_clerk_webhook_event(
    event_type: str,
    data: dict[str, Any],
) -> dict[str, Any]:
    """Build a Clerk webhook event body (Svix format)."""
    return {
        "data": data,
        "object": "event",
        "type": event_type,
    }


@pytest.fixture
def clerk_user_created_payload() -> dict[str, Any]:
    """Valid Clerk `user.created` webhook payload for new sign-up."""
    return _make_clerk_webhook_event(
        event_type="user.created",
        data={
            "id": "user_clerk_test_001",
            "object": "user",
            "email_addresses": [
                {
                    "id": "idn_test_001",
                    "email_address": "newchef@testrestaurant.com",
                    "verification": {"status": "verified"},
                }
            ],
            "first_name": "New",
            "last_name": "Chef",
            "created_at": int(time.time() * 1000),
            "updated_at": int(time.time() * 1000),
            "external_id": None,
            "primary_email_address_id": "idn_test_001",
        },
    )


@pytest.fixture
def clerk_user_created_existing_email_payload() -> dict[str, Any]:
    """Clerk `user.created` for a pre-existing user (invite-only flow)."""
    return _make_clerk_webhook_event(
        event_type="user.created",
        data={
            "id": "user_clerk_test_002",
            "object": "user",
            "email_addresses": [
                {
                    "id": "idn_test_002",
                    "email_address": "chef@testrestaurant.com",
                    "verification": {"status": "verified"},
                }
            ],
            "first_name": "Existing",
            "last_name": "Chef",
            "created_at": int(time.time() * 1000),
            "updated_at": int(time.time() * 1000),
            "external_id": None,
            "primary_email_address_id": "idn_test_002",
        },
    )


@pytest.fixture
def clerk_user_created_no_email_payload() -> dict[str, Any]:
    """Clerk `user.created` with missing email (edge case)."""
    return _make_clerk_webhook_event(
        event_type="user.created",
        data={
            "id": "user_clerk_test_003",
            "object": "user",
            "email_addresses": [],
            "first_name": "No",
            "last_name": "Email",
            "created_at": int(time.time() * 1000),
            "updated_at": int(time.time() * 1000),
        },
    )


@pytest.fixture
def clerk_user_updated_payload() -> dict[str, Any]:
    """Valid Clerk `user.updated` webhook payload."""
    return _make_clerk_webhook_event(
        event_type="user.updated",
        data={
            "id": "user_clerk_test_001",
            "object": "user",
            "email_addresses": [
                {
                    "id": "idn_test_001",
                    "email_address": "updatedchef@testrestaurant.com",
                    "verification": {"status": "verified"},
                }
            ],
            "first_name": "Updated",
            "last_name": "Chef",
            "updated_at": int(time.time() * 1000),
        },
    )


@pytest.fixture
def clerk_user_deleted_payload() -> dict[str, Any]:
    """Valid Clerk `user.deleted` webhook payload."""
    return _make_clerk_webhook_event(
        event_type="user.deleted",
        data={
            "id": "user_clerk_test_001",
            "object": "user",
            "deleted": True,
        },
    )


# ---------------------------------------------------------------------------
# Clerk signature helper (Svix)
# ---------------------------------------------------------------------------


def generate_svix_signature(
    payload: bytes,
    secret: str = CLERK_WEBHOOK_SECRET,
    msg_id: str = "msg_test_001",
    timestamp: int | None = None,
) -> dict[str, str]:
    """Generate valid Svix headers for Clerk webhook verification.

    Returns the three headers Clerk/Svix requires:
    - svix-id
    - svix-timestamp
    - svix-signature
    """
    ts = timestamp or int(time.time())

    # Svix signing: HMAC-SHA256 of "msg_id.timestamp.body"
    # The secret is base64-encoded with a "whsec_" prefix in production,
    # but for test fixtures we use the raw secret.
    signed_content = f"{msg_id}.{ts}.".encode() + payload
    signature = hmac.new(
        secret.encode("utf-8"),
        signed_content,
        hashlib.sha256,
    ).hexdigest()

    return {
        "svix-id": msg_id,
        "svix-timestamp": str(ts),
        "svix-signature": f"v1,{signature}",
    }


@pytest.fixture
def clerk_signature_factory():
    """Factory fixture that generates Svix/Clerk webhook signature headers.

    Usage in tests:
        headers = clerk_signature_factory(json.dumps(payload).encode())
    """
    def _factory(
        payload: bytes,
        secret: str = CLERK_WEBHOOK_SECRET,
        msg_id: str = "msg_test_001",
        timestamp: int | None = None,
    ) -> dict[str, str]:
        return generate_svix_signature(payload, secret, msg_id, timestamp)

    return _factory


# ---------------------------------------------------------------------------
# Mock Stripe client
# ---------------------------------------------------------------------------


@pytest.fixture
def mock_stripe_client() -> MagicMock:
    """Mocked Stripe SDK client for unit testing.

    Provides stubs for:
    - stripe.checkout.sessions.create()
    - stripe.customers.create()
    - stripe.webhooks.construct_event()
    - stripe.billing_portal.sessions.create()
    - stripe.subscriptions.cancel()
    """
    stripe = MagicMock()

    # Checkout session creation
    stripe.checkout.sessions.create.return_value = MagicMock(
        id="cs_test_checkout_001",
        url="https://checkout.stripe.com/pay/cs_test_checkout_001",
    )

    # Customer creation
    stripe.customers.create.return_value = MagicMock(
        id="cus_test_abc123",
    )

    # Billing portal session
    stripe.billing_portal.sessions.create.return_value = MagicMock(
        url="https://billing.stripe.com/session/test_portal",
    )

    # Subscription cancellation
    stripe.subscriptions.cancel.return_value = MagicMock(
        id="sub_test_xyz789",
        status="canceled",
    )

    return stripe


# ---------------------------------------------------------------------------
# Mock Supabase admin client for webhook handlers
# ---------------------------------------------------------------------------


@pytest.fixture
def mock_supabase_admin() -> MagicMock:
    """Mocked Supabase admin client (bypasses RLS) for webhook handlers.

    Provides chainable query builder stubs:
        mock_supabase_admin.from_("organizations").select("*").eq("id", ...).execute()
    """
    client = MagicMock()

    # Default: queries return empty results
    query_builder = MagicMock()
    query_builder.execute.return_value = MagicMock(data=[], count=0)
    query_builder.eq.return_value = query_builder
    query_builder.single.return_value = query_builder
    query_builder.maybeSingle.return_value = query_builder
    query_builder.select.return_value = query_builder
    query_builder.insert.return_value = query_builder
    query_builder.update.return_value = query_builder
    query_builder.upsert.return_value = query_builder

    client.from_.return_value = query_builder
    # Support both from_ and table (different Supabase client versions)
    client.table.return_value = query_builder

    return client


# ---------------------------------------------------------------------------
# Atomic usage counter stub (for concurrent tests)
# ---------------------------------------------------------------------------


class AtomicUsageCounter:
    """In-memory atomic usage counter for concurrent testing.

    Simulates the behavior of:
        UPDATE organizations
        SET invoice_count = invoice_count + 1
        WHERE id = $1 AND invoice_count < $2
        RETURNING invoice_count
    """

    def __init__(self, initial: int = 0, limit: int = DEMO_INVOICE_LIMIT) -> None:
        self._count = initial
        self._limit = limit
        import asyncio
        self._lock = asyncio.Lock()

    async def try_increment(self) -> tuple[bool, int]:
        """Attempt atomic increment. Returns (success, current_count)."""
        async with self._lock:
            if self._count >= self._limit:
                return False, self._count
            self._count += 1
            return True, self._count

    @property
    def count(self) -> int:
        """Current count (read-only)."""
        return self._count


@pytest.fixture
def atomic_invoice_counter() -> AtomicUsageCounter:
    """Atomic counter for invoice uploads (limit=10)."""
    return AtomicUsageCounter(initial=0, limit=DEMO_INVOICE_LIMIT)


@pytest.fixture
def atomic_export_counter() -> AtomicUsageCounter:
    """Atomic counter for master exports (limit=10)."""
    return AtomicUsageCounter(initial=0, limit=DEMO_EXPORT_LIMIT)


@pytest.fixture
def atomic_invoice_counter_at_8() -> AtomicUsageCounter:
    """Atomic counter pre-loaded to 8 (near limit)."""
    return AtomicUsageCounter(initial=8, limit=DEMO_INVOICE_LIMIT)
