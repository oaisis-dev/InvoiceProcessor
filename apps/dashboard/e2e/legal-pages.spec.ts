import { expect, test, type Page } from "@playwright/test";

// Privacy / Terms are public routes added to the Clerk public-route matcher
// in src/proxy.ts. These tests prove (1) they render without authentication,
// (2) the placeholder content from the source has been replaced, and
// (3) the footer links from the landing page actually navigate.
test.skip(
  process.env.E2E_ENABLE_SMOKE !== "1",
  "Set E2E_ENABLE_SMOKE=1 with valid Clerk envs to run legal-page e2e."
);

async function skipIfClerkBroken(page: Page) {
  const bodyText = await page.locator("body").innerText();
  if (/publishablekey passed to clerk is invalid/i.test(bodyText)) {
    test.skip(
      true,
      "Legal pages still execute server-side auth() and need a valid Clerk key."
    );
  }
}

test.describe("Privacy Policy", () => {
  test("@smoke /privacy is publicly accessible (no auth redirect)", async ({
    page,
  }) => {
    await page.goto("/privacy");
    await skipIfClerkBroken(page);

    // The whole point of adding /privacy to isPublicRoute in proxy.ts is that
    // signed-out users land on the page itself, not on /sign-in.
    expect(page.url()).not.toContain("/sign-in");
    await expect(page).toHaveURL(/\/privacy$/);
  });

  test("@smoke /privacy renders title, effective date, and Nav + Footer", async ({
    page,
  }) => {
    await page.goto("/privacy");
    await skipIfClerkBroken(page);

    if (page.url().includes("/sign-in")) {
      test.skip(true, "Clerk middleware gated /privacy in this env.");
    }

    await expect(
      page.getByRole("heading", { level: 1, name: "Privacy Policy" })
    ).toBeVisible();

    await expect(page.getByText(/^Effective:\s*10 May 2026$/)).toBeVisible();

    // Nav (shared landing component)
    await expect(
      page.getByRole("link", { name: "Invoice Intelligence — home" })
    ).toBeVisible();

    // Footer (shared landing component)
    await expect(page.getByText("© 2026 OAISIS")).toBeVisible();
  });

  test("@smoke /privacy contains expected section headings", async ({
    page,
  }) => {
    await page.goto("/privacy");
    await skipIfClerkBroken(page);
    if (page.url().includes("/sign-in")) {
      test.skip(true, "Clerk middleware gated /privacy in this env.");
    }

    // Spot-check first, middle, and last section so a structural regression
    // (missing import, accidental array slice) fails the test.
    await expect(
      page.getByRole("heading", { level: 2, name: "1. Introduction" })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: "10. Your Legal Rights" })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: "18. Changes to the Privacy Policy",
      })
    ).toBeVisible();

    // §10 has a bulleted list of state-privacy rights — verify it survived
    // the JSX → TSX port.
    await expect(
      page.getByText("The right to know/access what personal data we hold about you")
    ).toBeVisible();

    // Contact email is rendered as a mailto: link in §10 and §17.
    await expect(
      page.getByRole("link", { name: "hello@openoaisis.com" }).first()
    ).toHaveAttribute("href", "mailto:hello@openoaisis.com");
  });

  test("@smoke /privacy has correct page metadata", async ({ page }) => {
    await page.goto("/privacy");
    await skipIfClerkBroken(page);
    if (page.url().includes("/sign-in")) {
      test.skip(true, "Clerk middleware gated /privacy in this env.");
    }

    await expect(page).toHaveTitle(/Privacy Policy/);
  });
});

test.describe("Terms of Service", () => {
  test("@smoke /terms is publicly accessible (no auth redirect)", async ({
    page,
  }) => {
    await page.goto("/terms");
    await skipIfClerkBroken(page);

    expect(page.url()).not.toContain("/sign-in");
    await expect(page).toHaveURL(/\/terms$/);
  });

  test("@smoke /terms renders title, effective date, and Nav + Footer", async ({
    page,
  }) => {
    await page.goto("/terms");
    await skipIfClerkBroken(page);
    if (page.url().includes("/sign-in")) {
      test.skip(true, "Clerk middleware gated /terms in this env.");
    }

    await expect(
      page.getByRole("heading", { level: 1, name: "Terms of Service" })
    ).toBeVisible();
    await expect(page.getByText(/^Effective:\s*10 May 2026$/)).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Invoice Intelligence — home" })
    ).toBeVisible();
    await expect(page.getByText("© 2026 OAISIS")).toBeVisible();
  });

  test("@smoke /terms contains expected section headings", async ({ page }) => {
    await page.goto("/terms");
    await skipIfClerkBroken(page);
    if (page.url().includes("/sign-in")) {
      test.skip(true, "Clerk middleware gated /terms in this env.");
    }

    await expect(
      page.getByRole("heading", { level: 2, name: "1. Introduction" })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: "15. Dispute Resolution and Arbitration",
      })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: "21. Contact Us" })
    ).toBeVisible();
  });

  test("@smoke /terms §6 links to /privacy (placeholder replacement)", async ({
    page,
  }) => {
    await page.goto("/terms");
    await skipIfClerkBroken(page);
    if (page.url().includes("/sign-in")) {
      test.skip(true, "Clerk middleware gated /terms in this env.");
    }

    // Source had "[here] (insert link)" — verify it became a real Next.js
    // <Link> to /privacy.
    const privacyLinkInsideTos = page.locator("section", {
      has: page.getByRole("heading", {
        level: 2,
        name: "6. Privacy Policy",
      }),
    });
    await expect(
      privacyLinkInsideTos.getByRole("link", { name: "here" })
    ).toHaveAttribute("href", "/privacy");

    // Click-through actually navigates.
    await privacyLinkInsideTos.getByRole("link", { name: "here" }).click();
    await expect(page).toHaveURL(/\/privacy$/);
  });

  test("@smoke /terms §15 has Texas filled in (no placeholder)", async ({
    page,
  }) => {
    await page.goto("/terms");
    await skipIfClerkBroken(page);
    if (page.url().includes("/sign-in")) {
      test.skip(true, "Clerk middleware gated /terms in this env.");
    }

    const body = await page.locator("main").innerText();
    expect(body).toContain("binding arbitration in Texas, USA");
    expect(body).not.toContain("[Insert State, USA]");
    expect(body).not.toContain("[here]");
    expect(body).not.toContain("(insert link)");
  });

  test("@smoke /terms has correct page metadata", async ({ page }) => {
    await page.goto("/terms");
    await skipIfClerkBroken(page);
    if (page.url().includes("/sign-in")) {
      test.skip(true, "Clerk middleware gated /terms in this env.");
    }

    await expect(page).toHaveTitle(/Terms of Service/);
  });
});

test.describe("Landing footer wires legal links", () => {
  test("@smoke footer Privacy link navigates to /privacy", async ({ page }) => {
    await page.goto("/");
    await skipIfClerkBroken(page);
    if (page.url().includes("/sign-in")) {
      test.skip(true, "Clerk middleware gated `/` in this env.");
    }

    const privacyLink = page
      .getByRole("contentinfo")
      .getByRole("link", { name: "Privacy" });
    await expect(privacyLink).toHaveAttribute("href", "/privacy");
    await privacyLink.click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Privacy Policy" })
    ).toBeVisible();
  });

  test("@smoke footer Terms link navigates to /terms", async ({ page }) => {
    await page.goto("/");
    await skipIfClerkBroken(page);
    if (page.url().includes("/sign-in")) {
      test.skip(true, "Clerk middleware gated `/` in this env.");
    }

    const termsLink = page
      .getByRole("contentinfo")
      .getByRole("link", { name: "Terms" });
    await expect(termsLink).toHaveAttribute("href", "/terms");
    await termsLink.click();
    await expect(page).toHaveURL(/\/terms$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Terms of Service" })
    ).toBeVisible();
  });
});

test("@smoke no console errors on /privacy or /terms", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      if (/clerk/i.test(text) && /development/i.test(text)) return;
      errors.push(text);
    }
  });

  await page.goto("/privacy");
  await skipIfClerkBroken(page);
  if (page.url().includes("/sign-in")) {
    test.skip(true, "Clerk middleware gated /privacy in this env.");
  }
  await page.waitForLoadState("networkidle");

  await page.goto("/terms");
  await page.waitForLoadState("networkidle");

  expect(
    errors,
    `Legal pages logged console errors:\n${errors.join("\n")}`
  ).toEqual([]);
});
