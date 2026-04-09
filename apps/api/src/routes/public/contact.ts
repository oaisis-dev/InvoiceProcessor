/**
 * Public contact form — POST /api/public/contact (no auth required)
 * Translated from backend/api/src/routes/public/contact.py
 */

import { render } from "@invoiceprocessor/mailer";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { InvoiceProcessorEnv } from "../../types";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const app = new Hono<InvoiceProcessorEnv>();

// POST /api/public/contact — accept a public contact form submission
app.post("/contact", async (c) => {
  const container = c.get("container");
  const body = await c.req.json<{
    name: string;
    business_name: string;
    email: string;
    message?: string;
    demo_requested?: boolean;
  }>();

  // Validate / sanitize
  const name = (body.name ?? "").trim().slice(0, 200);
  const businessName = (body.business_name ?? "").trim().slice(0, 200);
  const email = (body.email ?? "").trim().toLowerCase();
  const message = body.message ? body.message.trim().slice(0, 5000) : null;
  const demoRequested = body.demo_requested ?? false;

  if (!name || !businessName) {
    throw new HTTPException(400, { message: "Name and business name are required." });
  }

  if (!EMAIL_RE.test(email)) {
    throw new HTTPException(400, { message: "Please enter a valid email address." });
  }

  // Persist to database
  const contactRepo = container.admin.contactRequest;
  const record = contactRepo.create({
    name,
    email,
    message,
    businessName,
    demoRequested,
  });

  // Send notification email (best-effort)
  try {
    const settingsRepo = container.admin.platformSettings;
    const setting = settingsRepo.getByKey("contact_notification_email");
    let recipientEmail: string | null = null;
    if (setting?.value) {
      const val = setting.value;
      recipientEmail = typeof val === "string" ? val.replace(/^"|"$/g, "") : String(val);
    }

    if (recipientEmail) {
      const subject = demoRequested
        ? `Demo Request from ${name} at ${businessName}`
        : `Contact from ${name} at ${businessName}`;
      const timestamp = new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC";
      const htmlContent = render("contact-form", { name, businessName, email, message, demoRequested, timestamp });
      await container.emailSender.send({
        toEmail: recipientEmail,
        toName: null,
        subject,
        htmlContent,
        replyTo: email,
      });
    }
  } catch (err) {
    console.error("Failed to send contact notification email", err);
  }

  return c.json({ ok: true, id: record?.id ?? null });
});

export { app as publicContactRouter };
