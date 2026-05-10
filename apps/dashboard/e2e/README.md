# Dashboard E2E (Playwright)

Playwright signs in via Clerk automatically before each suite run. No manual
auth-capture step.

## Test runs

```
bun run test:e2e:smoke    # @smoke specs only
bun run e2e:authed        # full suite
```

The `setup` project ([global.setup.ts](./global.setup.ts)) signs in the test
user via `@clerk/testing` and writes a session to `.playwright/auth.json`. The
`chromium` project depends on `setup` and reuses that session for every spec.

If you already have `bun run dev` running on port 3000, set
`PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000` to skip the auto-launched
webServer.

## One-time test-user bootstrap

The first run requires a Clerk dev-instance user that has also completed
your dashboard's onboarding (so a `users` row exists in Supabase). Bootstrap
once per developer / per fresh Clerk dev instance:

1. **Clerk dashboard** ([dashboard.clerk.com](https://dashboard.clerk.com))
   → your dev instance →
   - User & Authentication → Email, Phone, Username → enable email with
     **Verification: Email verification code**.
   - User & Authentication → Multi-factor → ensure MFA is **not required**.
   - User & Authentication → Restrictions → ensure `openoaisis.com` is
     allowed if an allowlist is active.

2. **Sign up via the real flow** so onboarding fires:
   ```
   bun run dev
   ```
   In a browser:
   - Visit `http://localhost:3000/sign-up`.
   - Email: `hello+clerk_test@openoaisis.com`.
   - Pick a strong password, store it in your password manager.
   - Verification code: `424242` (Clerk's fixed OTP for any `+clerk_test`
     subaddress on dev instances — no real email is sent).
   - Complete onboarding at `/getting-started` — accept the suggested
     "Openoaisis" team workspace, free plan. Land on `/home`.

3. **Add to `apps/dashboard/.env.local`** (gitignored):
   ```
   E2E_CLERK_USER_EMAIL=hello+clerk_test@openoaisis.com
   E2E_CLERK_USER_PASSWORD=<the password from step 2>
   ```

4. **Sanity check**: sign out and back in. You should land on `/home`, not
   `/getting-started`. If onboarding didn't persist, repeat step 2.

You also need the standard Clerk dev keys in `.env.local`:

```
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_SECRET_KEY=sk_test_...
```

`playwright.config.ts` fails fast at startup if either is missing or set to
the placeholder `pk_test_Y2xlcmsuZXhhbXBsZS5jb20k`.

## When to re-bootstrap

If sign-in starts failing with "couldn't find your account" (Clerk side) or
specs land on `/getting-started` (Supabase side), the test user has been
purged. Common causes: Clerk dev instance rotated, local Supabase volume
wiped, user deleted from Clerk dashboard. Repeat step 2 above.

## Adding a new spec

The chromium project arrives pre-authenticated. No `skipIfUnauthenticated`
or `E2E_ENABLE_SMOKE` gating needed — just write the spec:

```ts
import { expect, test } from "@playwright/test";

test("@smoke my new flow", async ({ page }) => {
  await page.goto("/home");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
});
```

If sign-in itself fails, the `setup` project fails first and `chromium` never
runs — that's the correct fail-fast behavior. Don't add redundant auth
checks inside specs.

## Files

- `.playwright/auth.json` — session storage state, written by `setup` project.
  Gitignored (contains JWTs). Treat as a secret.
- `global.setup.ts` — runs once per suite; obtains and persists the session.
- `playwright.config.ts` — defines the `setup` → `chromium` project chain
  and loads `.env.local` for Clerk keys.
