import { describe, expect, test } from "bun:test";
import { render } from "../renderer.js";

describe("render notification template", () => {
  test("renders title and body", () => {
    const html = render("notification", {
      title: "Invoice ready",
      body: "Vendor X — $100",
    });
    expect(html).toContain("Invoice ready");
    expect(html).toContain("Vendor X — $100");
    expect(html).toStartWith("<!DOCTYPE html>");
  });

  test("renders CTA button when ctaUrl provided", () => {
    const html = render("notification", {
      title: "Test",
      body: "Body",
      ctaUrl: "/invoices/123",
      appUrl: "https://app.example.com",
    });
    expect(html).toContain('href="https://app.example.com/invoices/123"');
    expect(html).toContain("View Details");
  });

  test("omits CTA button when ctaUrl not provided", () => {
    const html = render("notification", {
      title: "Test",
      body: "Body",
    });
    expect(html).not.toContain("View Details");
    expect(html).not.toContain("<a href=");
  });

  test("includes footer branding", () => {
    const html = render("notification", { title: "T", body: "B" });
    expect(html).toContain("Invoice Intelligence");
  });

  test("auto-escapes HTML in title and body", () => {
    const html = render("notification", {
      title: "<script>alert(1)</script>",
      body: '<img onerror="xss">',
    });
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;img onerror=");
    expect(html).not.toContain('<img onerror="xss">');
  });
});

describe("render contact-form template", () => {
  const locals = {
    name: "John Doe",
    businessName: "Acme Corp",
    email: "john@acme.com",
    message: "I need help",
    demoRequested: true,
    timestamp: "2026-04-09 12:00:00 UTC",
  };

  test("renders all contact fields", () => {
    const html = render("contact-form", locals);
    expect(html).toContain("John Doe");
    expect(html).toContain("Acme Corp");
    expect(html).toContain("john@acme.com");
    expect(html).toContain("I need help");
    expect(html).toContain("Yes");
    expect(html).toContain("2026-04-09 12:00:00 UTC");
  });

  test("renders mailto link for email", () => {
    const html = render("contact-form", locals);
    expect(html).toContain('href="mailto:john@acme.com"');
  });

  test("renders heading", () => {
    const html = render("contact-form", locals);
    expect(html).toContain("New Contact Form Submission");
  });

  test("renders 'No' when demoRequested is false", () => {
    const html = render("contact-form", { ...locals, demoRequested: false });
    expect(html).toContain("No");
  });

  test("renders fallback when message is null", () => {
    const html = render("contact-form", { ...locals, message: null });
    expect(html).toContain("No message provided");
  });

  test("auto-escapes HTML in user-provided fields", () => {
    const html = render("contact-form", {
      ...locals,
      name: '<script>alert("xss")</script>',
    });
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
  });
});

describe("template caching", () => {
  test("second render uses cached compiled template", () => {
    const html1 = render("notification", { title: "A", body: "B" });
    const html2 = render("notification", { title: "C", body: "D" });
    // Both should render different content (not stale cache)
    expect(html1).toContain("A");
    expect(html2).toContain("C");
    expect(html2).not.toContain('"A"');
  });
});
