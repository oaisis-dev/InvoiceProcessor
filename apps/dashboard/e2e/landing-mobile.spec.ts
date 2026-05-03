import { expect, test, type Page } from "@playwright/test";

/**
 * Mobile-viewport coverage for the public landing page.
 *
 * Catches the common mobile regressions: horizontal overflow, nav items that
 * forget to hide below sm, hero CTAs that wrap awkwardly, and the bento grid
 * not collapsing to a single column under md.
 *
 * Three viewports — 360 (small Android), 390 (iPhone 14), 768 (iPad / md
 * boundary) — so we hit both the mobile path and the breakpoint flip.
 */

test.skip(
  process.env.E2E_ENABLE_SMOKE !== "1",
  "Set E2E_ENABLE_SMOKE=1 with valid Clerk envs to run.",
);

type Viewport = { width: number; height: number };

const SMALL_PHONE: Viewport = { width: 360, height: 740 };
const PHONE: Viewport = { width: 390, height: 844 };
const TABLET: Viewport = { width: 768, height: 1024 };

async function loadAt(page: Page, viewport: Viewport) {
  await page.setViewportSize(viewport);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  if (page.url().includes("/sign-in")) {
    test.skip(true, "Clerk middleware gates `/` in this env.");
  }
  await page.waitForSelector(".bento-cell", { timeout: 15_000 });
  // Trigger scroll-reveals so every section paints.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(300);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(150);
}

async function horizontalOverflow(page: Page) {
  return page.evaluate(() => {
    const root = document.documentElement;
    return { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth };
  });
}

test("@smoke mobile 390: no horizontal overflow", async ({ page }) => {
  await loadAt(page, PHONE);
  const o = await horizontalOverflow(page);
  expect(
    o.scrollWidth,
    `horizontal scroll appeared at 390px (scrollWidth=${o.scrollWidth}, clientWidth=${o.clientWidth})`,
  ).toBeLessThanOrEqual(o.clientWidth + 1);
  await page.screenshot({ path: "test-results/mobile-390.png", fullPage: true });
});

test("@smoke mobile 360: no horizontal overflow", async ({ page }) => {
  await loadAt(page, SMALL_PHONE);
  const o = await horizontalOverflow(page);
  expect(
    o.scrollWidth,
    `horizontal scroll appeared at 360px (scrollWidth=${o.scrollWidth}, clientWidth=${o.clientWidth})`,
  ).toBeLessThanOrEqual(o.clientWidth + 1);
});

test("@smoke mobile nav: hamburger visible; Pricing/Sign in collapsed; Book a demo visible", async ({
  page,
}) => {
  await loadAt(page, PHONE);
  // Hamburger button is the mobile entry point.
  await expect(page.getByTestId("nav-menu-button")).toBeVisible();
  // Until the hamburger is opened, the Pricing/Sign in links are not visible
  // (inline copies are display:none below sm; panel copies are opacity-0).
  await expect(
    page.locator("header").getByRole("link", { name: "Pricing" }),
  ).toBeHidden();
  await expect(
    page.locator("header").getByRole("link", { name: "Sign in" }),
  ).toBeHidden();
  // Primary CTA stays inline so the conversion path is one tap.
  await expect(
    page.locator("header").getByRole("link", { name: "Book a demo" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Invoice Intelligence — home" }),
  ).toBeVisible();
});

test("@smoke mobile menu: opens, exposes Pricing + Sign in, closes on link click", async ({
  page,
}) => {
  await loadAt(page, PHONE);
  const button = page.getByTestId("nav-menu-button");
  const panel = page.locator("#nav-mobile-menu");

  await expect(button).toHaveAttribute("aria-expanded", "false");
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");

  // Inside the open panel, Pricing + Sign in must now be visible and
  // pointing where the unauth nav expects.
  const panelPricing = panel.getByRole("link", { name: "Pricing" });
  const panelSignIn = panel.getByRole("link", { name: "Sign in" });
  await expect(panelPricing).toBeVisible();
  await expect(panelPricing).toHaveAttribute("href", "#pricing");
  await expect(panelSignIn).toBeVisible();
  await expect(panelSignIn).toHaveAttribute("href", "/sign-in");

  // Tapping a panel link should close the menu (state goes back to false).
  await panelPricing.click();
  await expect(button).toHaveAttribute("aria-expanded", "false");
});

test("@smoke mobile menu: closes on outside click", async ({ page }) => {
  await loadAt(page, PHONE);
  const button = page.getByTestId("nav-menu-button");
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");

  // Click somewhere outside the header — the Hero is right below.
  await page.getByRole("heading", { level: 1 }).click();
  await expect(button).toHaveAttribute("aria-expanded", "false");
});

test("@smoke mobile: wordmark hidden, logo mark still visible", async ({
  page,
}) => {
  await loadAt(page, PHONE);
  // Wordmark text is display:none below sm so the header has room for the
  // hamburger + Book a demo CTA.
  const wordmark = page.getByTestId("nav-wordmark");
  await expect(wordmark).toBeHidden();
  const display = await wordmark.evaluate(
    (el) => getComputedStyle(el).display,
  );
  expect(display).toBe("none");
  // The logo link itself (and its aria-label) is still present so screen
  // readers and the parity check still locate "Invoice Intelligence — home".
  await expect(
    page.getByRole("link", { name: "Invoice Intelligence — home" }),
  ).toBeVisible();
});

test("@smoke mobile menu: closes on Escape", async ({ page }) => {
  await loadAt(page, PHONE);
  const button = page.getByTestId("nav-menu-button");
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");

  await page.keyboard.press("Escape");
  await expect(button).toHaveAttribute("aria-expanded", "false");
});

test("@smoke desktop: hamburger button hidden, inline nav visible", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  if (page.url().includes("/sign-in")) {
    test.skip(true, "Clerk middleware gates `/` in this env.");
  }
  await page.waitForSelector(".bento-cell", { timeout: 15_000 });

  await expect(page.getByTestId("nav-menu-button")).toBeHidden();
  await expect(page.getByTestId("nav-wordmark")).toBeVisible();
  await expect(
    page.locator("header").getByRole("link", { name: "Pricing" }),
  ).toBeVisible();
  await expect(
    page.locator("header").getByRole("link", { name: "Sign in" }),
  ).toBeVisible();
});

test("@smoke mobile hero: h1 + both CTAs visible and within viewport", async ({
  page,
}) => {
  await loadAt(page, PHONE);
  const h1 = page.getByRole("heading", { level: 1 });
  await expect(h1).toBeVisible();
  // Heading width must fit inside viewport — guards against unbreakable lines.
  const h1Box = await h1.boundingBox();
  expect(h1Box?.width ?? 0).toBeLessThanOrEqual(PHONE.width);

  await expect(
    page.getByRole("link", { name: "Book a 15-minute demo" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Get started" })).toBeVisible();
});

test("@smoke mobile floating chips: every chip is display:none", async ({
  page,
}) => {
  await loadAt(page, PHONE);
  const chips = page.locator(".float-chip");
  const count = await chips.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const display = await chips
      .nth(i)
      .evaluate((el) => getComputedStyle(el).display);
    expect(display, `chip ${i} should be hidden on mobile`).toBe("none");
  }
});

test("@smoke mobile bento grid: 4 cells stack to a single column", async ({
  page,
}) => {
  await loadAt(page, PHONE);
  const lefts = await page
    .locator(".bento-cell")
    .evaluateAll((cells) =>
      cells.map((c) => c.getBoundingClientRect().left),
    );
  expect(lefts).toHaveLength(4);
  // Single column → every cell shares the same left edge (within sub-pixel rounding).
  const [first, ...rest] = lefts;
  for (const l of rest) {
    expect(
      Math.abs(l - first),
      `bento cell drifted off the single-column axis (got ${l}, expected ~${first})`,
    ).toBeLessThanOrEqual(2);
  }
});

test("@smoke tablet 768: bento grid splits into two columns", async ({
  page,
}) => {
  await loadAt(page, TABLET);
  const lefts = await page
    .locator(".bento-cell")
    .evaluateAll((cells) =>
      cells.map((c) => c.getBoundingClientRect().left),
    );
  // At md+ the grid is 2 cols → first two cells must be on different x-coords.
  expect(Math.abs(lefts[0] - lefts[1])).toBeGreaterThan(40);
});

test("@smoke mobile: no console errors during render + scroll", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (/clerk/i.test(text) && /development/i.test(text)) return;
    errors.push(text);
  });
  await loadAt(page, PHONE);
  // Scroll through the whole page once more so each scroll-reveal fires.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(400);
  expect(
    errors,
    `console errors at 390px:\n${errors.join("\n")}`,
  ).toEqual([]);
});
