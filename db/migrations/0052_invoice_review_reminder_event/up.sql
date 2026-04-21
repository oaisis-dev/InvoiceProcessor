-- Add invoice.review_reminder event type for stale invoice reminders.

BEGIN;

ALTER TABLE public.activity_events DROP CONSTRAINT IF EXISTS activity_events_event_type_check;
ALTER TABLE public.activity_events ADD CONSTRAINT activity_events_event_type_check
  CHECK (event_type IN (
    -- Invoice events (13)
    'invoice.upload_batch_started',
    'invoice.ready_for_review',
    'invoice.processing_failed',
    'invoice.needs_attention',
    'invoice.approved',
    'invoice.exported',
    'invoice.retry_requested',
    'invoice.corrected',
    'invoice.deleted',
    'invoice.upload_skipped_duplicate',
    'invoice.duplicate_check_requested',
    'invoice.duplicate_resolved',
    'invoice.review_reminder',          -- NEW: stale review reminder

    -- Member events (7)
    'member.invite_accepted',
    'member.invite_declined',
    'member.role_changed',
    'member.deactivated',
    'member.invited',
    'member.invite_resent',
    'member.invite_revoked',

    -- Email events (11)
    'email.inbox_verification_failed',
    'email.inbox_auto_paused',
    'email.inbox_disconnected',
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

    -- System events (4)
    'system.config_updated',
    'system.workspace_created',
    'system.onboarding_completed',
    'system.settings_updated',

    -- Platform events (3)
    'platform.user_signup',
    'platform.org_created',
    'platform.subscription_changed'
  ));

COMMIT;
