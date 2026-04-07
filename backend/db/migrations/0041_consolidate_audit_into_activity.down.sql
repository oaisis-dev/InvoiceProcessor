-- Revert: restore original event_type and notification_policy constraints.

BEGIN;

-- Delete rows with new event types before restoring constraint
DELETE FROM public.activity_events
WHERE event_type IN (
  'invoice.upload_skipped_duplicate',
  'invoice.duplicate_check_requested',
  'invoice.duplicate_resolved',
  'member.invited',
  'member.invite_resent',
  'member.invite_revoked',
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
  'system.workspace_created',
  'system.onboarding_completed',
  'system.settings_updated'
);

-- Restore original event_type constraint
ALTER TABLE public.activity_events DROP CONSTRAINT IF EXISTS activity_events_event_type_check;
ALTER TABLE public.activity_events ADD CONSTRAINT activity_events_event_type_check
  CHECK (event_type IN (
    'invoice.upload_batch_started',
    'invoice.ready_for_review',
    'invoice.processing_failed',
    'invoice.needs_attention',
    'invoice.approved',
    'invoice.exported',
    'invoice.retry_requested',
    'invoice.corrected',
    'invoice.deleted',
    'member.invite_accepted',
    'member.invite_declined',
    'member.role_changed',
    'member.deactivated',
    'email.inbox_verification_failed',
    'email.inbox_auto_paused',
    'email.inbox_disconnected',
    'system.config_updated',
    'platform.user_signup',
    'platform.org_created',
    'platform.subscription_changed'
  ));

-- Delete rows with 'none' policy before restoring constraint
DELETE FROM public.activity_events WHERE notification_policy = 'none';

-- Restore original notification_policy constraint
ALTER TABLE public.activity_events DROP CONSTRAINT IF EXISTS activity_events_notification_policy_check;
ALTER TABLE public.activity_events ADD CONSTRAINT activity_events_notification_policy_check
  CHECK (notification_policy IN (
    'actor_only',
    'uploader_or_managers',
    'owners_only',
    'owners_and_affected',
    'standard',
    'platform_admins'
  ));

COMMIT;
