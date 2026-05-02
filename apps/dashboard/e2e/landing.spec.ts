import { expect, test, type Page } from "@playwright/test";

const DEMO_MAILTO = "mailto:chris@useoptimalai.com?subject=Demo request";

// The landing page renders without an authenticated session, so unlike
// `smoke.spec.ts` we do NOT require PLAYWRIGHT_STORAGE_STATE for most cases.
// The auth-aware Nav test (8) re-skips when no storage state is present.
test.skip(
  process.env.E2E_ENABLE_SMOKE !== "1",
  "Set E2E_ENABLE_SMOKE=1 with valid Clerk envs to run landing-page e2e."
);

async function skipIfClerkBroken(page: Page) {
  const bodyText = await page.locator("body").innerText();
  if (/publishablekey passed to clerk is invalid/i.test(bodyText)) {
    test.skip(
      true,
      "Landing page requires a valid Clerk publishable key for the server-side auth() call."
    );
  }
}

test("@smoke landing renders all sections", async ({ page }) => {
  await page.goto("/");
  await skipIfClerkBroken(page);

  await expect(
    page.getByRole("link", { name: "Invoice Intelligence — home" })
  ).toBeVisible();
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Finally. Clean, sharp invoice processing.",
    })
  ).toBeVisible();
  await expect(
    page.getByRole("heading", {
      level: 2,
      name: "You didn’t hire a controller to do data entry.",
    })
  ).toBeVisible();
  await expect(page.locator(".bento-cell")).toHaveCount(4);
  await expect(page.getByRole("heading", { level: 2, name: "Yes, we thought of that." })).toBeVisible();
  await expect(page.getByText("$200K")).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 2, name: "See it on your invoices." })
  ).toBeVisible();
  await expect(page.getByText("© 2026 OAISIS")).toBeVisible();
});

test("@smoke landing CTAs route correctly when unauthenticated", async ({ page }) => {
  await page.goto("/");
  await skipIfClerkBroken(page);

  // If we end up redirected to /sign-in, we have no clean unauth render
  // available — the Clerk middleware probably gates "/" in this env.
  if (page.url().includes("/sign-in")) {
    test.skip(true, "Clerk middleware gates `/` in this env; skip unauth CTA assertions.");
  }

  // Nav: Sign in is a Next.js Link → /sign-in
  await expect(page.getByRole("link", { name: "Sign in" }).first()).toHaveAttribute(
    "href",
    "/sign-in"
  );

  // Nav: Book a demo (mailto)
  await expect(page.getByRole("link", { name: "Book a demo" }).first()).toHaveAttribute(
    "href",
    DEMO_MAILTO
  );

  // Hero: Book a 15-minute demo
  await expect(
    page.getByRole("link", { name: "Book a 15-minute demo" })
  ).toHaveAttribute("href", DEMO_MAILTO);

  // Hero: Get started → /sign-up
  await expect(
    page.getByRole("link", { name: "Get started" })
  ).toHaveAttribute("href", "/sign-up");
});

test("@smoke clicking Sign in navigates to /sign-in", async ({ page }) => {
  await page.goto("/");
  await skipIfClerkBroken(page);

  if (page.url().includes("/sign-in")) {
    test.skip(true, "Clerk middleware gates `/` in this env.");
  }

  await page.getByRole("link", { name: "Sign in" }).first().click();
  await expect(page).toHaveURL(/\/sign-in/);
});

test("@smoke clicking Get started navigates to /sign-up", async ({ page }) => {
  await page.goto("/");
  await skipIfClerkBroken(page);

  if (page.url().includes("/sign-in")) {
    test.skip(true, "Clerk middleware gates `/` in this env.");
  }

  await page.getByRole("link", { name: "Get started" }).click();
  await expect(page).toHaveURL(/\/sign-up/);
});

test("@smoke mobile viewport hides floating chips", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await skipIfClerkBroken(page);

  if (page.url().includes("/sign-in")) {
    test.skip(true, "Clerk middleware gates `/` in this env.");
  }

  const chips = page.locator(".float-chip");
  const count = await chips.count();
  expect(count).toBeGreaterThan(0);
  // Tailwind `hidden md:inline-flex` / `hidden lg:inline-flex` — every chip
  // should be display:none below 768px.
  for (let i = 0; i < count; i++) {
    const display = await chips.nth(i).evaluate((el) => getComputedStyle(el).display);
    expect(display).toBe("none");
  }
});

test("@smoke reduced-motion freezes scroll-reveal animations", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await skipIfClerkBroken(page);

  if (page.url().includes("/sign-in")) {
    test.skip(true, "Clerk middleware gates `/` in this env.");
  }

  // The reduced-motion CSS forces all transition/animation-duration to ~0ms
  // inside .landing-root. Pick any scroll-reveal child and check.
  const reveal = page.locator(".scroll-reveal").first();
  await expect(reveal).toBeAttached();
  const transitionDuration = await reveal.evaluate(
    (el) => getComputedStyle(el).transitionDuration
  );
  // Computed style returns a comma-separated list when there are multiple
  // transitionable properties. Every value should be ~0s, not the 0.9s default.
  expect(transitionDuration).not.toContain("0.9s");
});

test("@smoke no console errors on landing render", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      // Suppress known-noisy Clerk dev warnings — they don't reflect real bugs
      // and are stripped in production builds.
      if (/clerk/i.test(text) && /development/i.test(text)) return;
      errors.push(text);
    }
  });

  await page.goto("/");
  await skipIfClerkBroken(page);
  if (page.url().includes("/sign-in")) {
    test.skip(true, "Clerk middleware gates `/` in this env.");
  }

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(500);

  expect(errors, `Landing page logged console errors:\n${errors.join("\n")}`).toEqual([]);
});

test("@smoke authenticated Nav shows Go to dashboard", async ({ page }) => {
  test.skip(
    !process.env.PLAYWRIGHT_STORAGE_STATE,
    "Set PLAYWRIGHT_STORAGE_STATE to a signed-in session file to run."
  );

  await page.goto("/");
  await skipIfClerkBroken(page);

  if (page.url().includes("/sign-in")) {
    test.skip(true, "Storage state did not produce a signed-in session.");
  }

  await expect(
    page.getByRole("link", { name: "Go to dashboard" }).first()
  ).toHaveAttribute("href", "/home");
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveCount(0);

  await page.getByRole("link", { name: "Go to dashboard" }).first().click();
  await expect(page).toHaveURL(/\/home/);
});
