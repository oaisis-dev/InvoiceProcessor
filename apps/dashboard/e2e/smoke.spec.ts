import { expect, test } from "@playwright/test";

test("@smoke authenticated user reaches /home", async ({ page }) => {
  await page.goto("/home");

  // Clerk middleware let us through — not redirected to /sign-in.
  // App user is provisioned — not bounced to /getting-started.
  await expect(page).toHaveURL(/\/home(\?|$)/);

  // Authenticated dashboard layout mounted: the sidebar nav landmark is
  // a stable accessibility-tree node that only exists inside (dashboard).
  await expect(
    page.getByRole("complementary", { name: "Main navigation" }),
  ).toBeVisible();

  // Home page content rendered — the h1 greeting from <HomeGreeting/>
  // ("Good morning, ...", "Hello, ..." etc) is the page's primary heading.
  await expect(
    page.getByRole("heading", { level: 1 }).first(),
  ).toBeVisible();
});

test.skip("@smoke invoices table navigates to review", async () => {
  // Phase 2 — needs deterministic seed data. See plan.
});

test.skip("@smoke invoice review actions are available", async () => {
  // Phase 2 — needs deterministic seed data. See plan.
});
