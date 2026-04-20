/**
 * Placeholder smoke test — ensures `bun test` finds at least one spec so the
 * Turbo pipeline doesn't fail with "No tests found!". Replace with real
 * integration/unit tests as they're written.
 */
import { expect, test } from "bun:test";

test("worker-invoice package smoke", () => {
  expect(1 + 1).toBe(2);
});
