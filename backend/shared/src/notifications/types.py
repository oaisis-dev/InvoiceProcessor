"""Types for the activity journal and notification system."""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any


class ActivityEventType(StrEnum):
    # Invoice events
    invoice_upload_batch_started = "invoice.upload_batch_started"
    invoice_ready_for_review = "invoice.ready_for_review"
    invoice_processing_failed = "invoice.processing_failed"
    invoice_needs_attention = "invoice.needs_attention"
    invoice_approved = "invoice.approved"
    invoice_exported = "invoice.exported"
    invoice_retry_requested = "invoice.retry_requested"
    invoice_corrected = "invoice.corrected"
    invoice_deleted = "invoice.deleted"
    invoice_upload_skipped_duplicate = "invoice.upload_skipped_duplicate"
    invoice_duplicate_check_requested = "invoice.duplicate_check_requested"
    invoice_duplicate_resolved = "invoice.duplicate_resolved"

    # Member events
    member_invite_accepted = "member.invite_accepted"
    member_invite_declined = "member.invite_declined"
    member_role_changed = "member.role_changed"
    member_deactivated = "member.deactivated"
    member_invited = "member.invited"
    member_invite_resent = "member.invite_resent"
    member_invite_revoked = "member.invite_revoked"

    # Email events
    email_inbox_verification_failed = "email.inbox_verification_failed"
    email_inbox_auto_paused = "email.inbox_auto_paused"
    email_inbox_disconnected = "email.inbox_disconnected"
    email_account_connected = "email.account_connected"
    email_account_tested = "email.account_tested"
    email_account_updated = "email.account_updated"
    email_account_paused = "email.account_paused"
    email_account_resumed = "email.account_resumed"
    email_account_disconnected = "email.account_disconnected"
    email_allowed_sender_added = "email.allowed_sender_added"
    email_allowed_sender_removed = "email.allowed_sender_removed"
    email_sender_recommendation_approved = "email.sender_recommendation_approved"
    email_sender_recommendation_dismissed = "email.sender_recommendation_dismissed"

    # System events
    system_config_updated = "system.config_updated"
    system_workspace_created = "system.workspace_created"
    system_onboarding_completed = "system.onboarding_completed"
    system_settings_updated = "system.settings_updated"

    # Platform events
    platform_user_signup = "platform.user_signup"
    platform_org_created = "platform.org_created"
    platform_subscription_changed = "platform.subscription_changed"


class NotificationCategory(StrEnum):
    invoice = "invoice"
    member = "member"
    email = "email"
    system = "system"
    platform = "platform"


class NotificationSeverity(StrEnum):
    info = "info"
    warning = "warning"
    critical = "critical"


class NotificationPolicy(StrEnum):
    actor_only = "actor_only"
    uploader_or_managers = "uploader_or_managers"
    owners_only = "owners_only"
    owners_and_affected = "owners_and_affected"
    standard = "standard"
    platform_admins = "platform_admins"
    none = "none"


class NotificationStatus(StrEnum):
    pending = "pending"
    processing = "processing"
    dispatched = "dispatched"
    skipped = "skipped"
    failed = "failed"


class DeliveryStatus(StrEnum):
    pending = "pending"
    sent = "sent"
    delivered = "delivered"
    failed = "failed"
    bounced = "bounced"


@dataclass(frozen=True)
class ActivityEventInput:
    """Input for creating a new activity event."""

    event_type: ActivityEventType
    category: NotificationCategory
    severity: NotificationSeverity
    notification_policy: NotificationPolicy
    org_id: str | None = None
    actor_user_id: str | None = None
    resource_type: str | None = None
    resource_id: str | None = None
    payload: dict[str, Any] = field(default_factory=dict)
    dedupe_key: str | None = None
