import { test as setup } from "@playwright/test";
import { clerk, clerkSetup } from "@clerk/testing/playwright";
import fs from "node:fs";
import path from "node:path";

const authFile = path.join(__dirname, "../.playwright/auth.json");

// First-run turbopack compile of /home can take 60-90s on a cold dev
// server. After the dev server warms up, subsequent runs are fast.
setup.setTimeout(240_000);

setup("authenticate via Clerk", async ({ page }) => {
  const email = process.env.E2E_CLERK_USER_EMAIL;
  const password = process.env.E2E_CLERK_USER_PASSWORD;
  if (!email || !password) {
    throw new Error(
      "E2E_CLERK_USER_EMAIL and E2E_CLERK_USER_PASSWORD must be set in apps/dashboard/.env.local. " +
        "Bootstrap the test user first — see apps/dashboard/e2e/README.md.",
    );
  }

  await clerkSetup();

  await page.goto("/", { waitUntil: "domcontentloaded" });
  await clerk.loaded({ page });
  await clerk.signIn({
    page,
    signInParams: { strategy: "password", identifier: email, password },
  });

  // First navigation to /home triggers turbopack compile (~30-90s on cold
  // dev server). Use domcontentloaded so we don't wait on every subresource;
  // the test timeout below covers the compile cost.
  await page.goto("/home", { waitUntil: "domcontentloaded" });

  // If the user has no Supabase row yet (first run against this Supabase
  // instance), the dashboard layout redirects to /getting-started, which
  // then auto-provisions via /api/auth/onboarding and redirects to /home.
  // Wait specifically for /home so storage state captures the post-
  // provisioning session.
  await page.waitForURL(/\/home(\?|$)/, { timeout: 120_000 });

  fs.mkdirSync(path.dirname(authFile), { recursive: true });
  await page.context().storageState({ path: authFile });
});
