import { expect, test, type Page } from "@playwright/test";

/**
 * Parity check: structure + theme of the integrated landing page must
 * match the deployed reference at oaisis-dev.github.io/invoice-intelligence-landing-page.
 *
 * Behavior tests live in `landing.spec.ts`. This file catches regressions where
 * a section is dropped, a heading is changed, the brand palette drifts, or
 * fonts get clobbered.
 *
 * CTA copy / hrefs are intentionally divergent (the integrated page rewires
 * Clerk auth routes); those divergences are pinned in the second test below.
 */

const REFERENCE_URL =
  "https://oaisis-dev.github.io/invoice-intelligence-landing-page/";

const FOREST_RGB = "rgb(39, 101, 61)"; // var(--forest) = #27653D

test.skip(
  process.env.E2E_ENABLE_SMOKE !== "1",
  "Set E2E_ENABLE_SMOKE=1 with valid Clerk envs to run landing parity."
);

test.beforeAll(async ({ request }) => {
  const res = await request.get(REFERENCE_URL).catch(() => null);
  if (!res || !res.ok()) {
    test.skip(
      true,
      `Reference site ${REFERENCE_URL} unreachable; skipping parity.`
    );
  }
});

type Signals = {
  h1: string;
  h2s: string[];
  bentoCells: number;
  faqs: number;
  impactText: string;
  copyright: string;
  forestRgb: string;
  fontFamily: string;
};

async function extractSignals(page: Page): Promise<Signals> {
  // Wait for the page to be visually settled. The first .bento-cell only
  // becomes visible after its scroll-reveal fires, so we scroll to bottom
  // first so every section gets observed at least once.
  await page.waitForSelector(".bento-cell", { timeout: 15_000 });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(400);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);

  const h1 = (await page.locator("h1").first().innerText()).trim();
  const h2s = (await page.locator("h2").allInnerTexts()).map((s) => s.trim());
  const bentoCells = await page.locator(".bento-cell").count();
  const faqs = await page.locator("#pricing h3").count();
  const impactText = (
    await page
      .locator(".impact-number")
      .first()
      .innerText()
      .catch(() => "")
  ).trim();
  const copyright = (
    await page
      .getByText(/©\s*2026\s*OAISIS/)
      .first()
      .innerText()
  ).trim();

  // bento-cell::before border-top is `2px solid var(--forest)` — the cleanest
  // signal that the brand palette is wired correctly on a real DOM element.
  const forestRgb = await page.evaluate(() => {
    const cell = document.querySelector(".bento-cell");
    if (!cell) return "";
    return getComputedStyle(cell, "::before").borderTopColor;
  });

  // Body's font-family on the reference site (where html/body inherit Inter)
  // and .landing-root font-family on the integrated page (where typography is
  // scoped) — both should resolve to a stack starting with Inter.
  const fontFamily = await page.evaluate(() => {
    const root =
      (document.querySelector(".landing-root") as HTMLElement | null) ??
      document.body;
    return getComputedStyle(root).fontFamily;
  });

  return { h1, h2s, bentoCells, faqs, impactText, copyright, forestRgb, fontFamily };
}

test("@smoke landing parity: structure + theme matches reference", async ({
  browser,
}) => {
  // Reference site — load in its own context so cookies/state don't bleed.
  const refCtx = await browser.newContext();
  const refPage = await refCtx.newPage();
  await refPage.goto(REFERENCE_URL, { waitUntil: "domcontentloaded" });
  const refSignals = await extractSignals(refPage);
  await refPage.screenshot({
    path: "test-results/parity-reference.png",
    fullPage: true,
  });
  await refCtx.close();

  // Integrated dashboard landing.
  const myCtx = await browser.newContext();
  const myPage = await myCtx.newPage();
  await myPage.goto("/", { waitUntil: "domcontentloaded" });
  if (myPage.url().includes("/sign-in")) {
    await myCtx.close();
    test.skip(true, "Clerk middleware gates `/` in this env.");
  }
  const mySignals = await extractSignals(myPage);
  await myPage.screenshot({
    path: "test-results/parity-mine.png",
    fullPage: true,
  });
  await myCtx.close();

  // Hero
  expect(mySignals.h1).toBe(refSignals.h1);

  // All H2 section headings, in order
  expect(mySignals.h2s).toEqual(refSignals.h2s);

  // Section counts (also pinned to absolute values so a missing section
  // can't silently match a drift in the reference).
  expect(mySignals.bentoCells).toBe(refSignals.bentoCells);
  expect(mySignals.bentoCells).toBe(4);
  expect(mySignals.faqs).toBe(refSignals.faqs);
  expect(mySignals.faqs).toBe(6);

  // Customer story impact number ($200K)
  expect(mySignals.impactText).toBe(refSignals.impactText);
  expect(mySignals.impactText).toBe("$200K");

  // Footer copyright
  expect(mySignals.copyright).toBe(refSignals.copyright);

  // Forest brand color must be wired into bento-cell corners on both.
  expect(refSignals.forestRgb).toBe(FOREST_RGB);
  expect(mySignals.forestRgb).toBe(FOREST_RGB);

  // Inter font family on both.
  expect(refSignals.fontFamily).toMatch(/Inter/);
  expect(mySignals.fontFamily).toMatch(/Inter/);
});

test("@smoke landing parity: intentional CTA divergences are stable", async ({
  page,
}) => {
  // Pinned divergences from the reference. If any of these regress (i.e. the
  // integrated page slips back to mailto for Sign in or "See pricing" for
  // the Hero secondary), the diff will surface here.
  await page.goto("/");
  if (page.url().includes("/sign-in")) {
    test.skip(true, "Clerk middleware gates `/` in this env.");
  }

  // Hero secondary: reference is "See pricing" → "#pricing".
  // Integrated is "Get started" → "/sign-up".
  await expect(
    page.getByRole("link", { name: "Get started" })
  ).toHaveAttribute("href", "/sign-up");
  await expect(page.getByRole("link", { name: "See pricing" })).toHaveCount(0);

  // Nav Sign in: reference is mailto, integrated is /sign-in.
  await expect(
    page.getByRole("link", { name: "Sign in" }).first()
  ).toHaveAttribute("href", "/sign-in");

  // Nav Pricing matches reference (anchor to FAQ section id="pricing").
  await expect(
    page.getByRole("link", { name: "Pricing" }).first()
  ).toHaveAttribute("href", "#pricing");

  // Footer has no "Pricing" link (reference does — we dropped it from
  // productLinks since Nav already exposes the same anchor).
  const footerPricing = page
    .locator("footer")
    .getByRole("link", { name: "Pricing" });
  await expect(footerPricing).toHaveCount(0);
});
