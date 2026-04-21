#!/usr/bin/env node
/**
 * Capture a signed-in Clerk session to .playwright/auth.json so Playwright
 * E2E tests can run as a real authenticated user.
 *
 * Usage (from apps/dashboard):
 *   1. Start the dev server in one terminal:
 *        npm run dev
 *   2. In another terminal, run:
 *        npm run e2e:auth:capture
 *   3. A Chromium window opens. Sign in via Google/Microsoft/email+password.
 *   4. Close the window when you're back on the dashboard at localhost:3000.
 *   5. auth.json is saved to apps/dashboard/.playwright/auth.json
 *      (gitignored — contains Clerk JWTs; treat as a secret).
 *
 * After the first capture, any Playwright run with
 *   PLAYWRIGHT_STORAGE_STATE=apps/dashboard/.playwright/auth.json
 *   E2E_ENABLE_SMOKE=1
 * executes against your signed-in session. Refresh if Clerk rotates tokens
 * (re-run this script).
 */

import { chromium } from "@playwright/test";
import { mkdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const AUTH_DIR = resolve(__dirname, "../.playwright");
const AUTH_FILE = resolve(AUTH_DIR, "auth.json");
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";

async function main() {
  if (!existsSync(AUTH_DIR)) {
    mkdirSync(AUTH_DIR, { recursive: true });
  }

  // eslint-disable-next-line no-console
  console.log(`
╔═══════════════════════════════════════════════════════════════════════════╗
║  Playwright auth capture                                                  ║
║                                                                           ║
║  1. A Chromium window will open at ${BASE_URL.padEnd(36)}║
║  2. Sign in with your normal credentials.                                 ║
║  3. Wait until you land on the dashboard, then CLOSE the window.          ║
║  4. Session will be saved to:                                             ║
║       apps/dashboard/.playwright/auth.json                                ║
║                                                                           ║
║  NEVER commit that file. It's ignored in .gitignore.                      ║
╚═══════════════════════════════════════════════════════════════════════════╝
`);

  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(BASE_URL);

  // Wait for the user to close the window.
  await page.waitForEvent("close", { timeout: 0 }).catch(() => {});

  await context.storageState({ path: AUTH_FILE });
  await browser.close();

  // eslint-disable-next-line no-console
  console.log(`\n✓ Saved session to ${AUTH_FILE}\n`);
  // eslint-disable-next-line no-console
  console.log(
    "Next: run authenticated E2E with:\n" +
      "  E2E_ENABLE_SMOKE=1 PLAYWRIGHT_STORAGE_STATE=" +
      AUTH_FILE +
      " npm run e2e:authed\n",
  );
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error("Capture failed:", err);
  process.exit(1);
});
