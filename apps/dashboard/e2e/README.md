# Dashboard E2E (Playwright)

## Test runs

Without auth (defaults — all `@smoke` tests self-skip):

```
npm run test:e2e:smoke
```

Full authenticated run (after one-time auth capture below):

```
E2E_ENABLE_SMOKE=1 PLAYWRIGHT_STORAGE_STATE=apps/dashboard/.playwright/auth.json npm run e2e:authed
```

## One-time auth capture

Playwright runs against a signed-in Clerk session by loading a pre-captured
storage state. To create or refresh it:

```
# Terminal 1 — dev server
npm run dev

# Terminal 2 — capture
npm run e2e:auth:capture
```

A Chromium window opens at `localhost:3000`. Sign in normally, wait until
you land on the dashboard, then **close the window**. The session is saved
to `apps/dashboard/.playwright/auth.json` (gitignored — contains JWTs;
treat as a secret).

If Clerk rotates tokens and tests start failing with unauthenticated errors,
re-run the capture.

## Writing a new E2E spec

Every spec follows the same gating pattern as `smoke.spec.ts` so the file
stays green for developers without Clerk/Supabase creds:

```ts
test.skip(
  process.env.E2E_ENABLE_SMOKE !== "1",
  "Set E2E_ENABLE_SMOKE=1 with a valid Playwright storage state to run.",
);

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  if (page.url().includes("/sign-in")) {
    test.skip(true, "Requires an authenticated session — see e2e/README.md.");
  }
});
```
