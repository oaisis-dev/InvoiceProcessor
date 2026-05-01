import { chromium } from "@playwright/test";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const AUTH_FILE = resolve(__dirname, "../.playwright/auth.json");
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ storageState: AUTH_FILE });
const page = await context.newPage();

await page.goto(`${BASE_URL}/`);
console.log("[after /] url:", page.url());
console.log("[after /] title:", await page.title());
const homeBody = await page.locator("body").innerText();
console.log("[after /] body excerpt:", homeBody.slice(0, 400).replace(/\s+/g, " "));

await page.goto(`${BASE_URL}/invoices`);
console.log("[after /invoices] url:", page.url());
console.log("[after /invoices] h1:", await page.locator("h1").first().textContent().catch(() => "(none)"));

await page.goto(`${BASE_URL}/invoices/review`);
console.log("[after /invoices/review] url:", page.url());
console.log("[after /invoices/review] title:", await page.title());

const heading = await page.locator("h1").first().textContent().catch(() => "(none)");
console.log("[after /invoices/review] h1:", heading);

const buttonCount = await page.getByRole("button", { name: /configure fields/i }).count();
console.log("[after /invoices/review] configure-fields button count:", buttonCount);

await browser.close();
