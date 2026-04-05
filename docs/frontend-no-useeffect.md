# Frontend Rule: No Direct `useEffect`

This repo bans direct `useEffect` in `apps/dashboard` and `apps/admin`. An
ESLint `no-restricted-syntax` rule warns on every direct call. The only
sanctioned wrapper is `useMountEffect` (`src/hooks/use-mount-effect.ts`) for
genuine one-time external-system sync.

**Why:** `useEffect` is the source of most infinite-loop, race-condition, and
dependency-hell bugs we hit. Most uses are compensating for things React
already models better: derived values, event handlers, keys, or a data layer.

This doc tells you what to write instead. When in doubt, re-read
[React's "You Might Not Need an Effect"](https://react.dev/learn/you-might-not-need-an-effect).

---

## Decision tree

Before reaching for an effect, ask in order:

1. **Can I compute this during render from existing state/props?** → do that. (Rule 1)
2. **Is this triggered by a user event?** → put it in the event handler. (Rule 3)
3. **Do I need to reset state when an id changes?** → use a `key` prop on the child. (Rule 5)
4. **Am I fetching data?** → use a query library, not an effect. (Rule 2, deferred)
5. **Am I syncing with a truly external system (DOM API, subscription, third-party widget) on mount?** → use `useMountEffect`. (Rule 4)
6. **None of the above?** → you probably still don't need an effect. Ask for help.

---

## The five replacement patterns

### Rule 1 — Derive state, don't sync it

If state is a pure function of other state/props, compute it inline. Don't
store it in a second `useState` and keep it in sync via an effect.

```tsx
// ❌ BAD — two renders, easy to go stale
const [products, setProducts] = useState([]);
const [filtered, setFiltered] = useState([]);
useEffect(() => {
  setFiltered(products.filter((p) => p.inStock));
}, [products]);

// ✅ GOOD — one render
const [products, setProducts] = useState([]);
const filtered = products.filter((p) => p.inStock);

// ✅ GOOD (expensive only) — memoize
const filtered = useMemo(() => products.filter((p) => p.inStock), [products]);
```

**Smell:** `useEffect(() => setX(fn(y)), [y])`. The second `useState` should
usually not exist.

**Exception — refs that track latest value:** Keeping a ref in sync with the
latest prop/callback (to avoid stale closures inside intervals/subscriptions)
is a legitimate pattern. We currently keep these as direct `useEffect` in
polling/auto-save hooks; don't rewrite them without tests.

### Rule 2 — Use a data-fetching library, not fetch-in-effect

**Status: deferred.** We haven't picked React Query vs SWR yet. Until then,
fetch-in-effect sites stay, but do not add new ones unless you have to.
New fetch-heavy features should wait for the query-library decision or use
Next.js server components / route loaders.

Why: effect-based fetching leaks race conditions, duplicates cache logic, and
re-implements cancellation badly.

```tsx
// ❌ BAD (to avoid for new code)
useEffect(() => {
  fetchProduct(productId).then(setProduct);
}, [productId]);

// ✅ GOOD (target state)
const { data } = useQuery(["product", productId], () => fetchProduct(productId));
```

### Rule 3 — Event handlers, not effects

If a user action causes the work, do the work in the handler. Do **not** flip
a state flag that an effect then reacts to.

```tsx
// ❌ BAD — flag-then-effect relay
const [liked, setLiked] = useState(false);
useEffect(() => {
  if (liked) {
    postLike();
    setLiked(false);
  }
}, [liked]);
return <button onClick={() => setLiked(true)}>Like</button>;

// ✅ GOOD
return <button onClick={() => postLike()}>Like</button>;
```

**Smell:** an effect reads a boolean flag, does the real work, then resets
the flag.

### Rule 4 — `useMountEffect` for one-time external sync

Use `useMountEffect` when you need to set up something against an external
system on mount and tear it down on unmount. The function runs exactly once
per component instance; its returned cleanup (if any) runs on unmount.

```tsx
import { useMountEffect } from "@/hooks/use-mount-effect";

useMountEffect(() => {
  const onKey = (e: KeyboardEvent) => { /* … */ };
  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
});
```

**Legitimate uses:**
- DOM event listeners / `matchMedia` / `IntersectionObserver`
- Third-party widget setup + teardown (Google sign-in, editor instances)
- Browser API subscriptions
- One-shot hydration-safe client reads (e.g. client timezone)

**Pre-flight checks before using it:**
- The effect body depends on **nothing** that changes per render. If it
  references props or state, you probably want Rule 5 (key) or a rewrite,
  not `useMountEffect`.
- Stale-closure risk: if your callback references props/state, capture the
  latest value via a ref that the parent updates, or re-architect.

### Rule 5 — Reset with `key`, not dependency choreography

If an effect's whole job is "re-initialize when this id changes," remount
the component by putting the id in `key`.

```tsx
// ❌ BAD — effect emulates remount
function VideoPlayer({ videoId }) {
  useEffect(() => { loadVideo(videoId); }, [videoId]);
}

// ✅ GOOD — React remounts for us
function VideoPlayer({ videoId }) {
  useMountEffect(() => { loadVideo(videoId); });
}
function Wrapper({ videoId }) {
  return <VideoPlayer key={videoId} videoId={videoId} />;
}
```

**Smell:** an effect whose only job is resetting local state / re-running
setup when an id prop changes.

---

## When `useMountEffect` isn't enough

If your case genuinely needs a reactive effect (dep array is not `[]` and
can't be restructured), the rule produces a lint **warning**, not an error.
You can leave the direct `useEffect` with an inline disable:

```ts
// eslint-disable-next-line no-restricted-syntax -- <one-line reason>
useEffect(() => { /* … */ }, [dep]);
```

**You must include a reason.** Acceptable reasons include:
- "subscription needs to re-bind when `open` changes"
- "stale-closure workaround in legacy polling hook; covered by X test"
- "reactive effect for external system sync"

Unacceptable reasons: "needed to make it work", "TODO", blank.

---

## Known exemptions (don't rewrite without tests)

These files/hooks knowingly use direct `useEffect` and must not be
refactored casually:

- `apps/dashboard/src/hooks/use-auto-save.ts` — debounced save with
  stale-closure refs
- `apps/dashboard/src/hooks/use-*-polling.ts`, `use-polling.ts`,
  `use-invoice-progress.ts`, `use-new-invoices.ts`, `use-unread-count.ts`,
  `use-email-ingestions.ts`, `use-notifications.ts` — interval/subscription
  lifecycles + Supabase realtime channels
- `src/components/spreadsheet/**` — third-party grid lifecycles
- `src/components/pdf-viewer.tsx` — DOM polling for embedpdf host node

These need a test harness before any rewrite. See
`apps/dashboard/src/hooks/use-mount-effect.ts` and the `no-restricted-syntax`
rule in `apps/{dashboard,admin}/eslint.config.mjs` for the enforcement.

---

## Checklist for new code

- [ ] I tried deriving the value inline first.
- [ ] If this is an event response, it's in an `onClick`/`onChange`/etc.
- [ ] If this resets on id change, the parent passes `key={id}`.
- [ ] If it really is external-system sync, I'm using `useMountEffect` and
      my dep array would be `[]`.
- [ ] If I wrote a direct `useEffect`, I added an inline disable with a
      one-line reason explaining why none of the above worked.
