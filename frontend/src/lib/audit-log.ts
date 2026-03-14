import { createAdminClient } from "@/lib/supabase/admin";
import type { AuthContext } from "@/lib/authz";

export type AuditAction =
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
  | "email_account_disconnected"
  | "member_invited"
  | "member_invite_resent"
  | "member_invite_revoked"
  | "member_invite_declined"
  | "member_invite_accepted"
  | "member_role_updated"
  | "member_deactivated";

type WriteAuditLogInput = {
  context: AuthContext;
  action: AuditAction;
  resourceType: string;
  resourceId?: string | null;
  changes?: Record<string, unknown> | null;
  ipAddress?: string | null;
};

export async function writeAuditLog({
  context,
  action,
  resourceType,
  resourceId = null,
  changes = null,
  ipAddress = null,
}: WriteAuditLogInput) {
  const adminSupabase = createAdminClient();

  const { error } = await adminSupabase.from("audit_logs").insert({
    org_id: context.orgId,
    user_id: context.appUserId,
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
