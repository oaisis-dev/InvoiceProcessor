import { useEffect } from "react";

/**
 * Runs `effect` once when the component mounts, and runs its returned
 * cleanup function (if any) on unmount.
 *
 * This is the only sanctioned replacement for `useEffect` in this codebase.
 * Use it for genuine external-system sync (DOM APIs, third-party widgets,
 * subscriptions). For anything else, see the rule set in AGENTS.md:
 *
 *   1. Derive state, don't sync it.
 *   2. Use a data-fetching library, not fetch-in-effect.
 *   3. Put actions in event handlers, not effects.
 *   4. Use `useMountEffect` for one-time external sync.
 *   5. Reset with `key`, not dependency choreography.
 */
export function useMountEffect(effect: () => void | (() => void)): void {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(effect, []);
}
