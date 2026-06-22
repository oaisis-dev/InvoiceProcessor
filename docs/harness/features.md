# GTM Agent — feature series index

Each GTM feature is a lane that registers onto the single orchestrator graph and
imports the Shared Contract from `app/src/index.ts`. The contract itself is owned
by **GTM007** and specified in [`gtm-flow-spec.md`](./gtm-flow-spec.md).

| Feature | Lane | Owns | Depends on | Status |
|---|---|---|---|---|
| **GTM007** | XCut substrate | `GTMState`, run loop, diff path, HITL, validators, stop conditions, trajectory, cost ledger, registry, memory ports — the Shared Contract | none | **this PR** |
| GTM008 | lead discovery / enrichment | `lead_discovery`, `account_enrichment` nodes | GTM007 | pending contract |
| GTM009 | ICP + outreach strategy | `icp_research`, `outreach_strategy` nodes | GTM007 | pending contract |
| GTM016 | (per epic) | — | GTM007 | re-routed onto contract after GTM007 merges |
| GTM010–018 | outbound / booking / scoping / follow-up / obs | business nodes + validators | GTM007 | downstream |

## Verification

- Substrate: `npm --prefix app run test:orchestrator` (OFFLINE).
- Types: `npm --prefix app run typecheck`.
- Cost ceiling helper: `scripts/cost_ledger.py` (mirrors `DEFAULT_STOP_CONDITIONS`).

## Guardrails referenced

- **C002 / C013** — features do not self-mark passing; an independent verifier does.
- **C008** — tests run OFFLINE; no secrets, no live LLM/network/MCP.
- **C010 / C012** — every run is bounded; stop ceilings may only be tightened.

## How a downstream lane plugs in

1. Import shared shapes from `app/src/index.ts` (never redefine them).
2. Implement `NodeFn`s that mutate state only via `ctx.recordDiff(diff)`.
3. Route any send/book/sign through a `GATED_ACTION` → HITL interrupt → `resume`.
4. Register agents/edges/validators via a `FeatureRegister`; `GTMRegistry.build()`
   enforces ownership.
5. Add OFFLINE tests (including tool-call ordering) with the in-memory stores.
