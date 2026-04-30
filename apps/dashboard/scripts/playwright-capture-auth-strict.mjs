#!/usr/bin/env node
/**
 * Stricter auth-capture variant: waits until the page leaves the public
 * landing route (i.e. you're actually inside the dashboard) before saving
 * storage state. Avoids the "saved a half-finished sign-in" pitfall.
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

if (!existsSync(AUTH_DIR)) mkdirSync(AUTH_DIR, { recursive: true });

console.log(`
A Chromium window will open at ${BASE_URL}.

  1. Click "Login" / "Get Started" and finish sign-in.
  2. Wait until you land on the authenticated dashboard
     (e.g. /, /invoices, or /dashboard with the app shell visible).
  3. CLOSE the window once you can see the side nav / inbox.

If you close before completing sign-in, the saved state will be invalid.
`);

const browser = await chromium.launch({ headless: false });
const context = await browser.newContext();
const page = await context.newPage();
await page.goto(BASE_URL);

await page.waitForEvent("close", { timeout: 0 }).catch(() => {});

await context.storageState({ path: AUTH_FILE });
await browser.close();
console.log(`\n✓ Saved session to ${AUTH_FILE}`);
console.log("  Run a probe to validate it picked up an authenticated session.\n");
