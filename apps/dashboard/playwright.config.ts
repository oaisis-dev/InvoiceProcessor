import { defineConfig, devices } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

// Load apps/dashboard/.env.local into process.env (without overwriting existing
// vars). Keeps Clerk dev keys + E2E_CLERK_USER_* out of the config file and
// out of the shell-export dance.
function loadEnvLocal() {
  const envPath = path.resolve(__dirname, ".env.local");
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}
loadEnvLocal();

const PLACEHOLDER_CLERK_KEY = "pk_test_Y2xlcmsuZXhhbXBsZS5jb20k";
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000";
const useLocalWebServer = !process.env.PLAYWRIGHT_BASE_URL;

if (useLocalWebServer) {
  const clerkKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  if (!clerkKey || clerkKey === PLACEHOLDER_CLERK_KEY) {
    throw new Error(
      "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY is missing or set to the placeholder " +
        `(${PLACEHOLDER_CLERK_KEY}). Set a real Clerk dev publishable key in ` +
        "apps/dashboard/.env.local before running Playwright.",
    );
  }
  if (!process.env.CLERK_SECRET_KEY) {
    throw new Error(
      "CLERK_SECRET_KEY is required for clerkSetup() — set it in apps/dashboard/.env.local.",
    );
  }
}

const STORAGE_STATE = path.join(__dirname, ".playwright/auth.json");

export default defineConfig({
  testDir: "./e2e",
  // Default per-test timeout. The setup project bumps this to 240s in
  // global.setup.ts to absorb cold-start turbopack compile of /home.
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  webServer: useLocalWebServer
    ? {
        command: "bun run dev -- --hostname 127.0.0.1 --port 3000",
        url: "http://127.0.0.1:3000",
        timeout: 120_000,
        reuseExistingServer: !process.env.CI,
        env: {
          NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
            process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY!,
          CLERK_SECRET_KEY: process.env.CLERK_SECRET_KEY!,
          ...(process.env.CLERK_WEBHOOK_SECRET
            ? { CLERK_WEBHOOK_SECRET: process.env.CLERK_WEBHOOK_SECRET }
            : {}),
          ...(process.env.NEXT_PUBLIC_CLERK_SIGN_UP_FORCE_REDIRECT_URL
            ? {
                NEXT_PUBLIC_CLERK_SIGN_UP_FORCE_REDIRECT_URL:
                  process.env.NEXT_PUBLIC_CLERK_SIGN_UP_FORCE_REDIRECT_URL,
              }
            : {}),
          ...(process.env.SUPABASE_URL
            ? { SUPABASE_URL: process.env.SUPABASE_URL }
            : {}),
          ...(process.env.SUPABASE_PUBLISHABLE_KEY
            ? { SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY }
            : {}),
          ...(process.env.SUPABASE_SECRET_KEY
            ? { SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY }
            : {}),
          ...(process.env.BACKEND_API_URL
            ? { BACKEND_API_URL: process.env.BACKEND_API_URL }
            : {}),
          ...(process.env.NEXT_PUBLIC_API_URL
            ? { NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL }
            : {}),
          ...(process.env.NEXT_PUBLIC_APP_URL
            ? { NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL }
            : {}),
        },
      }
    : undefined,
  projects: [
    { name: "setup", testMatch: /global\.setup\.ts/ },
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], storageState: STORAGE_STATE },
      dependencies: ["setup"],
    },
  ],
});
