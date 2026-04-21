/**
 * Template rendering -- maps event types to notification content.
 *
 * Produces in-app notification text (title/body/cta_url) and email content
 * (subject/html_body) for each activity event type.
 *
 * Email CTAs use generic /n/{resource_type}/{resource_id} or /n/{category}
 * redirect URLs -- the frontend owns the route mapping.
 */

import { render } from "@invoiceprocessor/mailer";
import { ActivityEventType } from "./models.ts";
import type { RenderedEmail, RenderedNotification } from "./models.ts";

// ---------------------------------------------------------------------------
// In-app notification templates
// {key} placeholders are filled from event payload + metadata
// ---------------------------------------------------------------------------
const INAPP_TEMPLATES: Record<string, { title: string; body?: string }> = {
  // Invoice events
  [ActivityEventType.invoice_upload_batch_started]: {
    title: "Invoices uploaded",
    body: "{count} file(s) queued for OCR processing",
  },
  [ActivityEventType.invoice_ready_for_review]: {
    title: "Invoice processed",
    body: "{vendor_name} #{invoice_number} — ${total} · quality {quality_score}/100 via {ocr_strategy}",
  },
  [ActivityEventType.invoice_processing_failed]: {
    title: "Processing failed",
    body: "{vendor_name} #{invoice_number} — {error_summary}",
  },
  [ActivityEventType.invoice_needs_attention]: {
    title: "Invoice needs attention",
    body: "{vendor_name} #{invoice_number} — {error_summary}",
  },
  [ActivityEventType.invoice_approved]: {
    title: "Invoice approved",
    body: "{vendor_name} #{invoice_number} — ${total}",
  },
  [ActivityEventType.invoice_exported]: {
    title: "Exported to Excel",
    body: "{vendor_name} #{invoice_number} — ${total} · batch of {selected_count} invoices",
  },
  [ActivityEventType.invoice_retry_requested]: {
    title: "Retry requested",
    body: "{vendor_name} #{invoice_number} — reprocessing attempt #{attempt}",
  },
  [ActivityEventType.invoice_corrected]: {
    title: "Invoice corrected",
    body: "{vendor_name} #{invoice_number} — corrections saved",
  },
  [ActivityEventType.invoice_deleted]: {
    title: "Invoice deleted",
    body: "{vendor_name} #{invoice_number} permanently removed",
  },
  [ActivityEventType.invoice_review_reminder]: {
    title: "Invoice awaiting review",
    body: "{vendor_name} #{invoice_number} has been waiting {hours_waiting} hours",
  },

  // Member events
  [ActivityEventType.member_invite_accepted]: {
    title: "New team member",
    body: "{member_email} joined the workspace",
  },
  [ActivityEventType.member_invite_declined]: {
    title: "Invite declined",
    body: "{member_email} declined the invitation",
  },
  [ActivityEventType.member_role_changed]: {
    title: "Member role updated",
    body: "{member_email} is now {new_role}",
  },
  [ActivityEventType.member_deactivated]: {
    title: "Member deactivated",
    body: "{member_email} was removed from the workspace",
  },

  // Email inbox events
  [ActivityEventType.email_inbox_verification_failed]: {
    title: "Email inbox verification failed",
    body: "Could not verify {inbox_email}",
  },
  [ActivityEventType.email_inbox_auto_paused]: {
    title: "Email inbox paused",
    body: "{inbox_email} was auto-paused due to errors",
  },
  [ActivityEventType.email_inbox_disconnected]: {
    title: "Email inbox disconnected",
    body: "{inbox_email} lost connection",
  },

  // System events
  [ActivityEventType.system_config_updated]: {
    title: "System configuration updated",
    body: "{config_area} settings were changed",
  },

  // Platform events (admin inbox)
  [ActivityEventType.platform_user_signup]: {
    title: "New user signup",
    body: "{user_email} created an account",
  },
  [ActivityEventType.platform_org_created]: {
    title: "New organization created",
    body: "{org_name} workspace created by {user_email}",
  },
  [ActivityEventType.platform_subscription_changed]: {
    title: "Subscription changed",
    body: "{org_name} changed to {new_plan}",
  },
};

const EMAIL_SUBJECT_PREFIX = "[Invoice Intelligence] ";

/** Render in-app notification content for an event. */
export function renderInApp(
  eventType: string,
  payload: Record<string, unknown>,
  resourceType?: string,
  resourceId?: string,
  category?: string,
): RenderedNotification {
  const template = INAPP_TEMPLATES[eventType];
  if (!template) {
    console.warn(`No in-app template for event type: ${eventType}`);
    return { title: eventType };
  }

  const ctx = { ...payload } as Record<string, string>;
  const title = safeFormat(template.title, ctx);
  const body = template.body ? safeFormat(template.body, ctx) : undefined;
  const cta_url = buildCtaUrl(resourceType, resourceId, category);

  return { title, body, cta_url };
}

/** Render email content for an event. */
export function renderEmail(
  eventType: string,
  payload: Record<string, unknown>,
  resourceType?: string,
  resourceId?: string,
  category?: string,
  appUrl = "",
): RenderedEmail {
  const inapp = renderInApp(eventType, payload, resourceType, resourceId, category);

  const subject = `${EMAIL_SUBJECT_PREFIX}${inapp.title}`;
  const bodyText = inapp.body ?? inapp.title;
  const html_body = render("notification", {
    title: inapp.title,
    body: bodyText,
    ctaUrl: inapp.cta_url,
    appUrl,
  });

  return { subject, html_body };
}

function buildCtaUrl(
  resourceType?: string,
  resourceId?: string,
  category?: string,
): string | undefined {
  if (resourceType && resourceId) return `/n/${resourceType}/${resourceId}`;
  if (category) return `/n/${category}`;
  return undefined;
}

/** Format a template string, leaving unknown {key} placeholders as-is. */
function safeFormat(template: string, ctx: Record<string, string>): string {
  try {
    return template.replace(/\{(\w+)\}/g, (match, key: string) => {
      const val = ctx[key];
      return val !== undefined ? String(val) : match;
    });
  } catch {
    return template;
  }
}

