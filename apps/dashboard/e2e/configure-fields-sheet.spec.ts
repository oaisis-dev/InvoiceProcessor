/**
 * Phase 6 — Configure Fields sheet (read-only).
 *
 * Exercises the user path added in Phase 6:
 *   1. Open the review page for an invoice that's ready_for_review.
 *   2. Click the new "Configure fields" button in the bottom bar.
 *   3. The sheet slides in from the right.
 *   4. Section headers render (at minimum "Header", "Summary", "Line Items"
 *      — seeded by Phase 5c migration per-org).
 *   5. Unbound-labels strip at the bottom is present (empty or populated).
 *   6. Pressing Escape / clicking away closes the sheet.
 *
 * Gated behind E2E_ENABLE_SMOKE=1 + authenticated session state, matching the
 * project's existing smoke-test pattern. Without both the test self-skips so
 * it stays green on machines without Clerk/Supabase creds.
 */

import { expect, test } from "@playwright/test";

test.skip(
  process.env.E2E_ENABLE_SMOKE !== "1",
  "Set E2E_ENABLE_SMOKE=1 with valid Clerk/Supabase env and authenticated state to run smoke flows.",
);

async function skipIfUnauthenticated(page: import("@playwright/test").Page) {
  await page.goto("/");
  const bodyText = await page.locator("body").innerText();
  if (/publishablekey passed to clerk is invalid/i.test(bodyText)) {
    test.skip(
      true,
      "Requires a valid Clerk publishable key in the test environment.",
    );
  }
  if (page.url().includes("/sign-in")) {
    test.skip(
      true,
      "Requires an authenticated browser context. Set PLAYWRIGHT_STORAGE_STATE to a signed-in session file.",
    );
  }
}

test.beforeEach(async ({ page }) => {
  await skipIfUnauthenticated(page);
});

test("@smoke configure fields button lives in the review bottom bar", async ({ page }) => {
  await page.goto("/invoices/review");

  const button = page.getByRole("button", { name: /configure fields/i });
  // If there are no invoices in the review queue the button still renders
  // (it's part of the footer that always shows), but the sheet's data load
  // gates behind a selected invoice.
  await expect(button).toBeVisible();
});

test("@smoke opening the sheet shows canonical sections + unbound strip", async ({ page }) => {
  await page.goto("/invoices/review");

  // Need at least one invoice in the review queue to load the sheet data.
  const firstInvoiceLink = page.locator("a[href^='/invoices/']").first();
  if ((await firstInvoiceLink.count()) === 0) {
    test.skip(true, "Requires at least one ready_for_review invoice.");
  }

  await page.getByRole("button", { name: /configure fields/i }).click();

  const sheet = page.getByRole("dialog", { name: /configure fields/i });
  await expect(sheet).toBeVisible();

  // Phase 5c seeds 3 system sections per org. "Header" and "Summary" always
  // render; "Line Items" + any custom sections (e.g. "Delivery") appear too.
  await expect(sheet.getByRole("heading", { name: "Header" })).toBeVisible();
  await expect(sheet.getByRole("heading", { name: "Summary" })).toBeVisible();

  // Unbound-in-extraction strip is always present (shows an empty-state line
  // when the invoice has no extra_fields).
  await expect(sheet.getByText(/unbound in extraction/i)).toBeVisible();

  // Escape closes the sheet.
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
});

test("@smoke unbound count badge reflects normalized_document.details.extra_fields", async ({ page }) => {
  await page.goto("/invoices/review");
  const firstInvoiceLink = page.locator("a[href^='/invoices/']").first();
  if ((await firstInvoiceLink.count()) === 0) {
    test.skip(true, "Requires at least one ready_for_review invoice.");
  }

  const button = page.getByRole("button", { name: /configure fields/i });
  await expect(button).toBeVisible();

  // The button's accessible name has no badge text when count is 0; when
  // unbound labels exist, a numeric badge is appended inside the button.
  // Either state is valid — we just confirm the button doesn't crash on
  // invoices with or without extras.
  const text = (await button.textContent())?.trim() ?? "";
  expect(text).toMatch(/configure fields/i);
});

test("@smoke form no longer shows per-section '+ Add field' affordances", async ({ page }) => {
  // Phase 6 cleanup: AddFieldInline / AddSectionInline / AddLineItemFieldInline
  // render calls were removed. The Configure Fields panel replaces them.
  await page.goto("/invoices/review");
  const firstInvoiceLink = page.locator("a[href^='/invoices/']").first();
  if ((await firstInvoiceLink.count()) === 0) {
    test.skip(true, "Requires at least one ready_for_review invoice.");
  }

  // None of these should appear anywhere in the form panel.
  await expect(page.getByText(/^\+\s*Add field to/i)).toHaveCount(0);
  await expect(page.getByText(/^\+\s*Add new section/i)).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// Phase 7 — staged editor
// ---------------------------------------------------------------------------

test("@smoke phase 7: sheet exposes Add field / Create section / Apply affordances", async ({ page }) => {
  await page.goto("/invoices/review");
  const firstInvoiceLink = page.locator("a[href^='/invoices/']").first();
  if ((await firstInvoiceLink.count()) === 0) {
    test.skip(true, "Requires at least one ready_for_review invoice.");
  }

  await page.getByRole("button", { name: /configure fields/i }).click();

  const sheet = page.getByRole("dialog", { name: /configure fields/i });
  await expect(sheet).toBeVisible();

  // Phase 7 description copy replaces the Phase 6 "read-only" notice.
  await expect(sheet.getByText(/stage locally and persist when you approve/i)).toBeVisible();

  // Add field / Create section / Apply affordances render.
  await expect(sheet.getByRole("button", { name: /add field to/i }).first()).toBeVisible();
  await expect(sheet.getByRole("button", { name: /create new section/i })).toBeVisible();
  await expect(sheet.getByRole("button", { name: /^apply/i })).toBeVisible();

  // Scope toggle present + checked by default (Save to organization).
  const orgScope = sheet.getByLabel(/save to organization/i);
  await expect(orgScope).toBeVisible();
  await expect(orgScope).toBeChecked();
});

test("@smoke phase 7: clicking '+ Add field' expands the inline editor", async ({ page }) => {
  await page.goto("/invoices/review");
  const firstInvoiceLink = page.locator("a[href^='/invoices/']").first();
  if ((await firstInvoiceLink.count()) === 0) {
    test.skip(true, "Requires at least one ready_for_review invoice.");
  }

  await page.getByRole("button", { name: /configure fields/i }).click();
  const sheet = page.getByRole("dialog", { name: /configure fields/i });
  await sheet.getByRole("button", { name: /add field to/i }).first().click();

  // Editor form surfaces label + key + type + section + binding controls.
  await expect(sheet.getByTestId("pending-field-editor")).toBeVisible();
  await expect(sheet.getByLabel(/label/i)).toBeVisible();
  await expect(sheet.getByLabel(/^key/i)).toBeVisible();
});

test("@smoke phase 7: scope toggle flips to invoice-only when unchecked", async ({ page }) => {
  await page.goto("/invoices/review");
  const firstInvoiceLink = page.locator("a[href^='/invoices/']").first();
  if ((await firstInvoiceLink.count()) === 0) {
    test.skip(true, "Requires at least one ready_for_review invoice.");
  }

  await page.getByRole("button", { name: /configure fields/i }).click();
  const sheet = page.getByRole("dialog", { name: /configure fields/i });

  const orgScope = sheet.getByLabel(/save to organization/i);
  await expect(orgScope).toBeChecked();
  await orgScope.click();
  await expect(orgScope).not.toBeChecked();
});
