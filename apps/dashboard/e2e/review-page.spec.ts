/**
 * Review page (`/invoices/review`) end-to-end coverage.
 *
 * Companion to:
 *   - configure-fields-sheet.spec.ts — exercises the Configure Fields modal in
 *     isolation (sections, picker, scope toggle).
 *   - configure-fields-line-item-extras.spec.ts — per-line extras flow inside
 *     that modal.
 *
 * This file covers the review *surface* — the sidebar, URL sync, keyboard
 * nav, and the round-trip between staged pending fields in the modal and
 * their rendered representation in the form. Approve flow is intentionally
 * NOT exercised: it mutates org_canonical_fields + org_term_mappings on the
 * target environment, and we don't want test runs polluting staging
 * (let alone prod). Read-only and locally-staged-state checks only.
 *
 * Gating mirrors the rest of the e2e suite: requires E2E_ENABLE_SMOKE=1 and
 * a captured Clerk session at .playwright/auth.json (PLAYWRIGHT_STORAGE_STATE).
 * Without both, every test self-skips.
 */

import { expect, test, type Page } from "@playwright/test";

test.skip(
  process.env.E2E_ENABLE_SMOKE !== "1",
  "Set E2E_ENABLE_SMOKE=1 with valid Clerk/Supabase env and PLAYWRIGHT_STORAGE_STATE to run.",
);

async function skipIfUnauthenticated(page: Page) {
  // Probe a known auth-gated route. The marketing landing at `/` renders
  // the same way for signed-in and signed-out users, so we can't rely on
  // it to detect auth state. /invoices/review is auth-gated and either
  // (a) renders the review surface or (b) shows Clerk's hosted sign-in
  // (URL stays at the original path; only the body content swaps).
  await page.goto("/invoices/review");
  const bodyText = await page.locator("body").innerText();
  if (/publishablekey passed to clerk is invalid/i.test(bodyText)) {
    test.skip(true, "Requires a valid Clerk publishable key.");
  }
  if (
    page.url().includes("/sign-in") ||
    /sign in to invoice intelligence|sign in with google|sign in with microsoft/i.test(
      bodyText,
    )
  ) {
    test.skip(
      true,
      "Requires an authenticated session — run e2e:auth:capture and complete sign-in fully before closing the window.",
    );
  }
}

/**
 * Open the review page and self-skip if there are no invoices to act on.
 * Returns the count of sidebar invoice items so individual tests can decide
 * whether they have enough data to assert against.
 */
async function gotoReviewWithData(page: Page): Promise<number> {
  await page.goto("/invoices/review");
  // Wait for either the sidebar to render or the empty state.
  const empty = page.getByText(/no invoices/i);
  const items = page.locator("button:has(p.font-medium)").filter({
    has: page.locator("p.font-medium"),
  });
  await Promise.race([
    empty.first().waitFor({ state: "visible", timeout: 10_000 }).catch(() => null),
    items.first().waitFor({ state: "visible", timeout: 10_000 }).catch(() => null),
  ]);
  return items.count();
}

test.beforeEach(async ({ page }) => {
  await skipIfUnauthenticated(page);
});

// ---------------------------------------------------------------------------
// Page shell + sidebar groups
// ---------------------------------------------------------------------------

test("@smoke review page shows sidebar + form + pdf panes", async ({ page }) => {
  await gotoReviewWithData(page);

  // Sidebar search input present.
  await expect(page.getByPlaceholder(/search invoices/i)).toBeVisible();

  // Bottom bar Configure fields button present (always rendered — even with
  // no selection — so it's a stable signal that the page loaded).
  await expect(
    page.getByRole("button", { name: /configure fields/i }),
  ).toBeVisible();
});

test("@smoke sidebar renders Ready-for-review and (when present) Approved buckets", async ({
  page,
}) => {
  const itemCount = await gotoReviewWithData(page);
  if (itemCount === 0) test.skip(true, "Empty review queue.");

  // At least one of these three labels must show. Approved is collapsed by
  // default (defaultOpen={false}) but its header is still in the DOM, so
  // `toBeVisible` works for the label.
  const labels = ["Missing info", "Ready for review", "Approved"];
  let foundAny = false;
  for (const label of labels) {
    const el = page.getByRole("button", { name: new RegExp(`^${label}\\s*\\d`) });
    if ((await el.count()) > 0) {
      foundAny = true;
    }
  }
  expect(foundAny).toBe(true);
});

test("@smoke search input filters the sidebar", async ({ page }) => {
  const itemCount = await gotoReviewWithData(page);
  if (itemCount < 2) test.skip(true, "Need at least 2 invoices to verify filtering.");

  // Type a string highly unlikely to match any vendor → sidebar should empty
  // out into the "No invoices found." empty state. Use an unusual sentinel
  // to minimise false positives.
  await page.getByPlaceholder(/search invoices/i).fill("__zzz_no_match_xyz__");
  await expect(page.getByText(/no invoices found/i)).toBeVisible();

  // Clear and confirm rows return.
  await page.getByPlaceholder(/search invoices/i).fill("");
  await expect(page.getByText(/no invoices found/i)).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// URL sync — fixed in 0e7c… (selectInvoice helper)
// ---------------------------------------------------------------------------

test("@smoke clicking a sidebar invoice updates ?id= in the URL", async ({
  page,
}) => {
  const itemCount = await gotoReviewWithData(page);
  if (itemCount < 2) test.skip(true, "Need at least 2 invoices to switch between.");

  const initialUrl = new URL(page.url());
  const initialId = initialUrl.searchParams.get("id");

  // Click the second sidebar item — pick by index in the rendered list.
  const items = page.locator("button:has(p.font-medium)");
  await items.nth(1).click();

  // URL must now reflect the new id and not equal the initial one.
  await expect.poll(() => new URL(page.url()).searchParams.get("id")).not.toBe(initialId);
  await expect.poll(() => new URL(page.url()).searchParams.get("id")).not.toBeNull();
});

test("@smoke keyboard 'n' / 'p' navigation also updates the URL", async ({
  page,
}) => {
  const itemCount = await gotoReviewWithData(page);
  if (itemCount < 2) test.skip(true, "Need at least 2 invoices to navigate.");

  const beforeId = new URL(page.url()).searchParams.get("id");

  // The keyboard handler ignores keypresses while the user is typing in an
  // input. Click the form panel area first to take focus off the search box.
  await page.locator("body").click();
  await page.keyboard.press("n");

  await expect.poll(() => new URL(page.url()).searchParams.get("id")).not.toBe(beforeId);

  const afterN = new URL(page.url()).searchParams.get("id");
  await page.keyboard.press("p");
  await expect.poll(() => new URL(page.url()).searchParams.get("id")).not.toBe(afterN);
});

test("@smoke landing on /invoices/review?id=<x> selects that invoice", async ({
  page,
}) => {
  const itemCount = await gotoReviewWithData(page);
  if (itemCount < 1) test.skip(true, "Empty review queue.");

  // Capture an id we know exists, then navigate fresh with it as ?id=.
  const presentId = new URL(page.url()).searchParams.get("id");
  if (!presentId) test.skip(true, "No initial id in URL — can't test deep-link.");

  await page.goto(`/invoices/review?id=${presentId}`);
  // The same id should still be in the URL after server render.
  expect(new URL(page.url()).searchParams.get("id")).toBe(presentId);
});

// ---------------------------------------------------------------------------
// Configure Fields ↔ form round-trip (Pending field add → render → remove)
//
// Fully local (no API calls until Approve), so safe against any environment.
// ---------------------------------------------------------------------------

test("@smoke staging a field via Configure Fields renders it in the form with a Pending badge", async ({
  page,
}) => {
  const itemCount = await gotoReviewWithData(page);
  if (itemCount === 0) test.skip(true, "Empty review queue.");

  await page.getByRole("button", { name: /configure fields/i }).click();
  const sheet = page.getByRole("dialog", { name: /configure fields/i });
  await expect(sheet).toBeVisible();

  // Use the per-section "+ Add field to <section>" affordance with the
  // first available section. Skip if no add buttons render (e.g. an org
  // with no sections — unlikely but possible in fixtures).
  const addBtn = sheet.getByRole("button", { name: /add field to/i }).first();
  if ((await addBtn.count()) === 0) test.skip(true, "No section accepts new fields.");

  await addBtn.click();
  const editor = sheet.getByTestId("pending-field-editor");
  await expect(editor).toBeVisible();

  // Fill a label that's almost certainly not already a canonical key, so
  // we can find it in the form afterward by exact match. Tag it with a
  // timestamp suffix so reruns don't collide visually.
  const stamp = Date.now().toString().slice(-6);
  const label = `E2E Probe ${stamp}`;
  await editor.getByLabel(/label/i).fill(label);
  // Click outside to trigger the auto-slug onBlur, then commit.
  await editor.getByLabel(/label/i).blur();
  await editor.getByRole("button", { name: /add field|save row/i }).click();

  // Apply (closes the sheet, leaving pendingConfig populated).
  await sheet.getByRole("button", { name: /^apply/i }).click();
  await expect(sheet).toBeHidden();

  // Field renders in the form with a Pending badge attached.
  await expect(page.getByText(label)).toBeVisible();
  // The Pending badge is a sibling — use a flexible nearby selector.
  await expect(page.getByText(/^pending$/i).first()).toBeVisible();
});

test("@smoke removing a Pending field via the form's × syncs back to pendingConfig", async ({
  page,
}) => {
  const itemCount = await gotoReviewWithData(page);
  if (itemCount === 0) test.skip(true, "Empty review queue.");

  // Stage a pending field first (mirrors the previous test's setup so this
  // case is self-contained and can run in isolation).
  await page.getByRole("button", { name: /configure fields/i }).click();
  const sheet = page.getByRole("dialog", { name: /configure fields/i });
  await expect(sheet).toBeVisible();

  const addBtn = sheet.getByRole("button", { name: /add field to/i }).first();
  if ((await addBtn.count()) === 0) test.skip(true, "No section accepts new fields.");
  await addBtn.click();
  const editor = sheet.getByTestId("pending-field-editor");
  const stamp = Date.now().toString().slice(-6);
  const label = `Removable ${stamp}`;
  await editor.getByLabel(/label/i).fill(label);
  await editor.getByLabel(/label/i).blur();
  await editor.getByRole("button", { name: /add field|save row/i }).click();
  await sheet.getByRole("button", { name: /^apply/i }).click();
  await expect(sheet).toBeHidden();

  // Confirm field is in the form, then click its × button.
  const fieldLabel = page.getByText(label, { exact: true });
  await expect(fieldLabel).toBeVisible();
  // The × button is hover-revealed (`opacity-0 group-hover/field:opacity-100`).
  // Hover the field's container first to reveal it.
  await fieldLabel.hover();
  await page
    .getByRole("button", { name: new RegExp(`remove ${label}`, "i") })
    .click();

  // Field is gone from the form.
  await expect(fieldLabel).toHaveCount(0);

  // And gone from the modal — reopen and confirm Apply count is empty.
  await page.getByRole("button", { name: /configure fields/i }).click();
  const reopened = page.getByRole("dialog", { name: /configure fields/i });
  await expect(reopened).toBeVisible();
  // The Apply button shows the pending count in parens when > 0.
  // After our remove, the counter should NOT show "(1)" (or higher).
  const applyBtn = reopened.getByRole("button", { name: /^apply/i });
  await expect(applyBtn).not.toHaveText(/Apply\s+\(\d+\)/);
});

// ---------------------------------------------------------------------------
// Approved bucket
//
// Soft check — the section header rendering depends on whether any invoices
// are in `approved` status on the target environment. Don't assert presence
// unconditionally (that would flake on a fresh env with zero approvals).
// ---------------------------------------------------------------------------

test("@smoke approved invoices render in their own collapsed bucket when present", async ({
  page,
}) => {
  await gotoReviewWithData(page);

  const approvedHeader = page.getByRole("button", {
    name: /^Approved\s*\d+$/,
  });
  if ((await approvedHeader.count()) === 0) {
    test.skip(true, "No approved invoices in this environment.");
  }

  // Header visible (label + count). Default state is collapsed, so the
  // child invoice rows shouldn't be in the visible DOM yet — clicking the
  // header should reveal them.
  await expect(approvedHeader).toBeVisible();
  await approvedHeader.click();

  // After expansion, at least one InvoiceItem should render below the
  // header. We use the same pattern as the search-filter test — sidebar
  // items render as buttons containing a vendor `<p>` element.
  const items = page.locator("button:has(p.font-medium)");
  expect(await items.count()).toBeGreaterThan(0);
});
