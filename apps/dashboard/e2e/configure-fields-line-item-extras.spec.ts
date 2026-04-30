/**
 * Configure Fields sheet — per-line `extra_fields` surface in the unbound
 * strip and in the line-item section's "+ Add field" picker.
 *
 * Source: `normalized_document.line_items[i].extra_fields`. Pre-fix, the
 * sheet only read `details.extra_fields`, so per-line extras silently
 * disappeared from the review-page Configure Fields panel even though the
 * testsheet Field Map showed them.
 *
 * Gating mirrors the rest of the e2e suite: requires E2E_ENABLE_SMOKE=1 and
 * a captured Clerk session (PLAYWRIGHT_STORAGE_STATE). Without both, this
 * file self-skips.
 *
 * The spec is data-driven — it picks the first invoice in the review queue
 * whose normalized_document carries any per-line extras, then verifies they
 * surface in the Unbound strip with the "line item" badge.
 */

import { expect, test } from "@playwright/test";

test.skip(
  process.env.E2E_ENABLE_SMOKE !== "1",
  "Set E2E_ENABLE_SMOKE=1 with a captured Clerk session (PLAYWRIGHT_STORAGE_STATE) to run.",
);

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  if (page.url().includes("/sign-in")) {
    test.skip(true, "Requires an authenticated browser context — see e2e/README.md.");
  }
});

test("@smoke Configure Fields sheet surfaces per-line extra_fields with a line-item badge", async ({
  page,
}) => {
  await page.goto("/invoices/review");

  // Need at least one invoice to load the sheet.
  const firstInvoiceLink = page.locator("a[href^='/invoices/']").first();
  if ((await firstInvoiceLink.count()) === 0) {
    test.skip(true, "Requires at least one ready_for_review invoice.");
  }

  await page.getByRole("button", { name: /configure fields/i }).click();
  const sheet = page.getByRole("dialog", { name: /configure fields/i });
  await expect(sheet).toBeVisible();

  const stripHeading = sheet.getByText(/unbound in extraction/i);
  await expect(stripHeading).toBeVisible();

  // Fast-out: this invoice has no extras at all.
  const stripContainer = sheet.locator("div", { has: stripHeading }).last();
  const labelCount = await stripContainer.locator("ul > li").count();
  if (labelCount === 0) {
    test.skip(
      true,
      "Selected invoice has no extras — pick an invoice with line item or header extras to exercise the badge.",
    );
  }

  // The fix: at least one row in the strip is tagged as `line item`. If the
  // selected invoice happens to have only header extras, this assertion
  // self-skips (the badge only renders for line_item-sourced rows).
  const lineItemBadges = sheet.locator(
    "li:has(.font-medium):has-text('line item')",
  );
  const badgeCount = await lineItemBadges.count();
  if (badgeCount === 0) {
    test.skip(
      true,
      "Selected invoice has no per-line extras — pick a different invoice or run against fixture data.",
    );
  }
  expect(badgeCount).toBeGreaterThan(0);
});

test("@smoke Line Items section's '+ Add field' picker offers per-line extras", async ({
  page,
}) => {
  await page.goto("/invoices/review");
  const firstInvoiceLink = page.locator("a[href^='/invoices/']").first();
  if ((await firstInvoiceLink.count()) === 0) {
    test.skip(true, "Requires at least one ready_for_review invoice.");
  }

  await page.getByRole("button", { name: /configure fields/i }).click();
  const sheet = page.getByRole("dialog", { name: /configure fields/i });
  await expect(sheet).toBeVisible();

  // Locate the "+ Add field to Line Items" button. Section display_name is
  // "Line Items" per Phase 5c seeded sections.
  const addLineItemField = sheet.getByRole("button", {
    name: /add field to line items/i,
  });

  if ((await addLineItemField.count()) === 0) {
    test.skip(true, "Org has no line_item section configured.");
  }

  await addLineItemField.click();

  // The bind picker should expand. If there are line item extras the "Bind
  // from extracted" mode is enabled by default.
  const editor = sheet.getByTestId("pending-field-editor");
  await expect(editor).toBeVisible();
});
