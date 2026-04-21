-- Extend activity_events to cover all audit_log actions, enabling audit_logs removal.

BEGIN;

-- 1. Extend event_type CHECK constraint with new types
ALTER TABLE public.activity_events DROP CONSTRAINT IF EXISTS activity_events_event_type_check;
ALTER TABLE public.activity_events ADD CONSTRAINT activity_events_event_type_check
  CHECK (event_type IN (
    -- Original invoice events (9)
    'invoice.upload_batch_started',
    'invoice.ready_for_review',
    'invoice.processing_failed',
    'invoice.needs_attention',
    'invoice.approved',
    'invoice.exported',
    'invoice.retry_requested',
    'invoice.corrected',
    'invoice.deleted',
    -- New invoice events (3)
    'invoice.upload_skipped_duplicate',
    'invoice.duplicate_check_requested',
    'invoice.duplicate_resolved',

    -- Original member events (4)
    'member.invite_accepted',
    'member.invite_declined',
    'member.role_changed',
    'member.deactivated',
    -- New member events (3)
    'member.invited',
    'member.invite_resent',
    'member.invite_revoked',

    -- Original email inbox events (3)
    'email.inbox_verification_failed',
    'email.inbox_auto_paused',
    'email.inbox_disconnected',
    -- New email events (8)
    'email.account_connected',
    'email.account_tested',
    'email.account_updated',
    'email.account_paused',
    'email.account_resumed',
    'email.account_disconnected',
    'email.allowed_sender_added',
    'email.allowed_sender_removed',
    'email.sender_recommendation_approved',
    'email.sender_recommendation_dismissed',

    -- Original system events (1)
    'system.config_updated',
    -- New system events (3)
    'system.workspace_created',
    'system.onboarding_completed',
    'system.settings_updated',

    -- Original platform events (3)
    'platform.user_signup',
    'platform.org_created',
    'platform.subscription_changed'
  ));

-- 2. Add 'none' to notification_policy for audit-only events
ALTER TABLE public.activity_events DROP CONSTRAINT IF EXISTS activity_events_notification_policy_check;
ALTER TABLE public.activity_events ADD CONSTRAINT activity_events_notification_policy_check
  CHECK (notification_policy IN (
    'actor_only',
    'uploader_or_managers',
    'owners_only',
    'owners_and_affected',
    'standard',
    'platform_admins',
    'none'
  ));

COMMIT;
