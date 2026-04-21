import "server-only";

const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";

/**
 * Send an invitation email to a new team member.
 * Uses Brevo API directly — no dependency on the dispatcher service.
 */
export async function sendInvitationEmail(params: {
  recipientEmail: string;
  inviteUrl: string;
  orgName: string;
  invitedByName: string;
  role: string;
}): Promise<void> {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.BREVO_SENDER_EMAIL ?? "noreply@useoptimal.ai";
  const senderName = process.env.BREVO_SENDER_NAME ?? "Invoice Intelligence";

  if (!apiKey) {
    console.warn("[send-invitation] BREVO_API_KEY not set — skipping email");
    return;
  }

  const subject = `You've been invited to ${params.orgName} on Invoice Intelligence`;

  const htmlContent = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f9fafb; padding: 40px 0;">
  <div style="max-width: 480px; margin: 0 auto; background: white; border-radius: 12px; padding: 40px; border: 1px solid #e5e7eb;">
    <h1 style="font-size: 20px; font-weight: 600; color: #111827; margin: 0 0 8px;">You're invited to join ${escapeHtml(params.orgName)}</h1>
    <p style="font-size: 14px; color: #6b7280; margin: 0 0 24px; line-height: 1.5;">
      ${escapeHtml(params.invitedByName)} has invited you to join
      <strong>${escapeHtml(params.orgName)}</strong> as a
      <strong>${escapeHtml(params.role)}</strong>.
    </p>
    <a href="${escapeHtml(params.inviteUrl)}"
       style="display: inline-block; background: #0b6e4f; color: white; text-decoration: none; padding: 10px 24px; border-radius: 8px; font-size: 14px; font-weight: 500;">
      Accept Invitation
    </a>
    <p style="font-size: 12px; color: #9ca3af; margin: 24px 0 0; line-height: 1.5;">
      This invitation expires in 7 days. If you didn't expect this, you can ignore it.
    </p>
  </div>
</body>
</html>`.trim();

  const response = await fetch(BREVO_API_URL, {
    method: "POST",
    headers: {
      "api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      sender: { email: senderEmail, name: senderName },
      to: [{ email: params.recipientEmail, name: params.recipientEmail }],
      subject,
      htmlContent,
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    console.error(`[send-invitation] Brevo error: ${response.status} ${text}`);
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
