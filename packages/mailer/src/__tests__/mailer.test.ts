import { describe, expect, test } from "bun:test";
import { Mailer } from "../mailer.js";
import type { EmailMessage, EmailSendResult, EmailSenderPort } from "../sender/port.js";

/** Mock sender that records calls. */
class MockEmailSender implements EmailSenderPort {
  readonly provider = "mock";
  readonly sent: EmailMessage[] = [];

  async send(message: EmailMessage): Promise<EmailSendResult> {
    this.sent.push(message);
    return { providerMessageId: "mock-123", provider: "mock" };
  }
}

describe("Mailer", () => {
  test("render returns HTML string without sending", () => {
    const sender = new MockEmailSender();
    const mailer = new Mailer({ sender });

    const html = mailer.render("notification", { title: "Test", body: "Hello" });

    expect(html).toContain("Test");
    expect(html).toContain("Hello");
    expect(html).toStartWith("<!DOCTYPE html>");
    expect(sender.sent).toHaveLength(0);
  });

  test("render injects appUrl from constructor", () => {
    const sender = new MockEmailSender();
    const mailer = new Mailer({ sender, appUrl: "https://app.test.com" });

    const html = mailer.render("notification", {
      title: "T",
      body: "B",
      ctaUrl: "/invoices/1",
    });

    expect(html).toContain("https://app.test.com/invoices/1");
  });

  test("renderAndSend renders template and sends email", async () => {
    const sender = new MockEmailSender();
    const mailer = new Mailer({ sender, appUrl: "https://app.test.com" });

    const result = await mailer.renderAndSend(
      "notification",
      { title: "Invoice ready", body: "Vendor X", ctaUrl: "/invoices/1" },
      { email: "user@test.com", name: "Test User" },
      "[Invoice Intelligence] Invoice ready",
    );

    expect(result.providerMessageId).toBe("mock-123");
    expect(result.provider).toBe("mock");
    expect(sender.sent).toHaveLength(1);

    const msg = sender.sent[0]!;
    expect(msg.toEmail).toBe("user@test.com");
    expect(msg.toName).toBe("Test User");
    expect(msg.subject).toBe("[Invoice Intelligence] Invoice ready");
    expect(msg.htmlContent).toContain("Invoice ready");
    expect(msg.htmlContent).toContain("Vendor X");
    expect(msg.htmlContent).toContain("https://app.test.com/invoices/1");
  });

  test("renderAndSend sets toName to null when name not provided", async () => {
    const sender = new MockEmailSender();
    const mailer = new Mailer({ sender });

    await mailer.renderAndSend(
      "notification",
      { title: "T", body: "B" },
      { email: "user@test.com" },
      "Subject",
    );

    expect(sender.sent[0]!.toName).toBeNull();
  });

  test("renderAndSend passes replyTo option", async () => {
    const sender = new MockEmailSender();
    const mailer = new Mailer({ sender });

    await mailer.renderAndSend(
      "notification",
      { title: "T", body: "B" },
      { email: "user@test.com" },
      "Subject",
      { replyTo: "reply@test.com" },
    );

    expect(sender.sent[0]!.replyTo).toBe("reply@test.com");
  });

  test("send passes message directly to sender", async () => {
    const sender = new MockEmailSender();
    const mailer = new Mailer({ sender });

    const message: EmailMessage = {
      toEmail: "user@test.com",
      toName: "User",
      subject: "Direct",
      htmlContent: "<p>Pre-rendered</p>",
    };

    const result = await mailer.send(message);

    expect(result.provider).toBe("mock");
    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0]!.htmlContent).toBe("<p>Pre-rendered</p>");
  });
});
