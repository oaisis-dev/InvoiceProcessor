import { createAdminClient } from "@/lib/supabase/admin";
import type { AuthContext } from "@/lib/authz";

export type AuditAction =
  | "workspace_created"
  | "onboarding_completed"
  | "invoice_uploaded"
  | "invoice_upload_skipped_duplicate"
  | "invoice_corrected"
  | "invoice_approved"
  | "invoice_exported"
  | "settings_updated"
  | "vendor_rule_created"
  | "vendor_rule_updated"
  | "vendor_rule_deleted"
  | "location_backfill_applied"
  | "invoice_deleted"
  | "email_account_connected"
  | "email_account_tested"
  | "email_account_updated"
  | "email_account_paused"
  | "email_account_resumed"
  | "email_account_disconnected"
  | "email_allowed_sender_added"
  | "email_allowed_sender_removed"
  | "email_sender_recommendation_approved"
  | "email_sender_recommendation_dismissed"
  | "member_invited"
  | "member_invite_resent"
  | "member_invite_revoked"
  | "member_invite_declined"
  | "member_invite_accepted"
  | "member_role_updated"
  | "member_deactivated";

type WriteAuditLogInput = {
  action: AuditAction;
  resourceType: string;
  resourceId?: string | null;
  changes?: Record<string, unknown> | null;
  ipAddress?: string | null;
} & (
  | {
      context: AuthContext;
      orgId?: never;
      userId?: never;
    }
  | {
      context?: never;
      orgId: string;
      userId?: string | null;
    }
);

export async function writeAuditLog({
  context,
  orgId,
  userId,
  action,
  resourceType,
  resourceId = null,
  changes = null,
  ipAddress = null,
}: WriteAuditLogInput) {
  const adminSupabase = createAdminClient();
  const resolvedOrgId = context?.orgId ?? orgId;
  const resolvedUserId = context?.appUserId ?? userId ?? null;

  const { error } = await adminSupabase.from("audit_logs").insert({
    org_id: resolvedOrgId,
    user_id: resolvedUserId,
    action,
    resource_type: resourceType,
    resource_id: resourceId,
    changes,
    ip_address: ipAddress,
  });

  if (error) {
    throw new Error(`Failed to write audit log (${action}): ${error.message}`);
  }
}
