# GTM Agent — Flow Spec & Shared Contract

> **Status:** source of truth, established by GTM007.
> Verification: `npm --prefix app run test:orchestrator` (OFFLINE — no LLM/network/MCP).
>
> Everything under **§ Shared Contract** is **owned and FIXED** here. Downstream
> features (GTM008–GTM018) **import** these shapes from `app/src/index.ts` and are
> **forbidden from redefining** them. To change a contract type you widen the
> owning file in a contract PR — you never fork the shape inside a feature lane.

---

## 0. Topology

The GTM agent is a single LangGraph-style `StateGraph` over one canonical
`GTMState`. A cross-cutting **XCut** lane wraps every business lane and owns the
substrate the business nodes plug into:

```
XCut (wraps every lane):
  orch      GTM Orchestrator   StateGraph over GTMState; decides WHAT
  harness   SWE-agent loop      decides HOW: diffs, validators, recovery, trajectory
  approval  Compliance/HITL     interrupt before send/book/sign; CAN-SPAM/CASL; real-calendar-only
  mem       memory tiers        short=context / working=GTMState / task=postgres / long-term=graph+vector
  obs       trajectory + evals  streamed to dashboard/
```

GTM007 ships the XCut substrate ONLY — **no business node and no domain side
effect**. Lead discovery, qualify, outreach, booking, proposal, follow-up nodes
arrive in GTM008+ and register onto this graph.

---

## Shared Contract

All symbols below are exported from `app/src/index.ts`.

### §1 `GTMState` — working memory (`state/gtm-state.ts`)

The canonical state has **exactly 10 top-level keys** (an 11th is a contract
change). Every nested type ships a zod `*Schema` and an inferred `type`.

| key | type | notes |
|---|---|---|
| `company` | `CompanyProfile` | id/name + enrichment fields (`revenuePerEmployeeUsd`, `segment`, `enrichedAt`, …) |
| `icpFit` | `ICPFitScore \| null` | `score` 0–1, `fit`, `confidence` |
| `contacts` | `Contact[]` | `stakeholderType`, `optedOut`, `linkedinUrl`, … |
| `signals` | `Signal[]` | `sourceUrl`, `confidence` |
| `outreachPlan` | `OutreachPlan \| null` | typed `OutreachStep[]` (`channel`/`touch`/`sent`), `claimsGrounded`, `qualityGatePassed`, `exhausted` status |
| `emailThread` | `EmailThread \| null` | `intent`, `objectionType` |
| `calendarStatus` | `CalendarStatus` | `eventId`, `meetingLink`, `routedToAe`, `noShow` |
| `projectScope` | `ProjectScope \| null` | `whyNow`/`pain`/`goals`/`readiness`/`auditPhase`/`pricingModel`/`proposalStatus` |
| `nextAction` | `NextAction \| null` | `agentId`, `action`, `rationale` |
| `approvalRequired` | `boolean` | working flag set by the diff path |

### §2 Enums & fixed tables

- **§2.3 `AGENT_IDS`** (`agents/types.ts`) — the fixed 10: `icp_research`,
  `account_enrichment`, `lead_discovery`, `outreach_strategy`,
  `outbound_execution`, `meeting_booking`, `project_scoping`,
  `customer_followup`, `gtm_orchestrator`, `compliance_approval`.
- **§2.3 `MCP_SERVERS`** — `slack`, `gmail`, `salesforce`, `calendar`,
  `pandadoc`, `web`; `TOOL_SCOPES` — `read`, `write`. A `ToolPermission` is
  `{ server, tool, scope, gated }`.
- **§2.4 `DEFAULT_STOP_CONDITIONS`** (`orchestrator/stop-conditions.ts`) —
  `{ maxIterations: 8, maxToolCalls: 30, costCeilingUsd: 1.0 }`. Codes:
  `max_iterations | max_tool_calls | cost_ceiling | success | validation_failure`.
  **Ceilings may only be tightened, never removed** (C010/C012) — `resolveStopConditions`
  clamps any override to `min(default, override)`.
- **§2.6 `GATED_ACTIONS`** (`orchestrator/hitl.ts`) — the send/book/sign verbs
  that require HITL: `outbound.send_email`, `outbound.send_smartlead`,
  `followup.send_touch`, `booking.create_event`, `booking.route_to_ae`,
  `proposal.send_document`, `proposal.request_signature`.
  `APPROVAL_DECISIONS` — `approve | reject | edit`.
- **§2.7 `TRAJECTORY_PHASES`** (`harness/trajectory.ts`) — `inspect`,
  `find_signals`, `open_sources`, `extract`, `score_confidence`, `update_graph`,
  `draft_action`, `validate`, `inspect_risks`, `patch`, `retest`, `execute`,
  `request_approval`.
- **§2.8 `COST_KINDS`** (`harness/cost-ledger.ts`) — `llm | tool | mcp`.
- **§4 `MEMORY_TIERS`** (`state/memory.ts`) — `short | working | task | long_term`.

### §3 Run loop & the one-true diff path (`orchestrator/graph.ts`)

A node is `NodeFn = (state, ctx) => Promise<NodeReturn>`. It **never writes state
directly** — it drafts a `ProposedActionDiff` and hands it to `ctx.recordDiff`.

`NodeContext`: `recordDiff(diff)`, `incrementToolCalls(n?)`, `addCost(usd)`,
`log(entry)`, `runId`.

```
START
  → check_stop_conditions        (breach → { status:"stopped", reason } → END)
  → run_node                      (iterationCount++, node returns NodeOutcome)
  → classify_outcome
        interrupt  → hitl.enqueue → { status:"interrupted", request } → END
        completed  → drain_pending_diffs
        ValidationRejection (thrown from recordDiff) → { status:"validation_failure", reasons } → END
  → drain_pending_diffs
        diff.requiresApproval || isGatedAction(diff.action)
            → defense-in-depth: synthesise interrupt, do NOT apply → { status:"interrupted" }
        else applyDiff → DiffRecord + TrajectoryEntry(phase:"draft_action")
  → advance  (nextNode = result.nextNode ?? staticEdge[current]; null → { status:"ok" })
```

`recordDiff` runs `runValidators` (AND-fold) immediately; a failure throws
`ValidationRejection`. `ctx.addCost(usd)` updates the live counter **and** records
a `CostEvent` to the `CostLedger` in the **same call** so the two never drift.

`CompiledGraph.resume(state, decision, diff)` closes the HITL loop:
`approve`/`edit` re-validate then apply the diff and log `phase:"execute"`;
`reject` drops it and logs `phase:"request_approval"` with a rejected validation,
leaving state unchanged.

`RunResult` is a discriminated union — `ok | stopped | validation_failure |
interrupted` — and **every** variant carries `diffLog: DiffRecord[]`,
`trajectory: TrajectoryEntry[]`, and `counters: RunCounters`.

### §4 Registry & ownership invariants (`orchestrator/registry.ts`)

Feature lanes register via `Registry` (`addAgent`/`addEdge`/`addValidator`/
`setEntry`). `GTMRegistry.build(features)` assembles the single graph and asserts:

1. every `AgentNode.id` is one of the fixed `AGENT_IDS` (else `Unknown AgentId`);
2. no duplicate agent (else `Duplicate agent`);
3. every **gated** action an agent emits is backed by a covering `write`
   permission (else `… without a covering write permission`).

### §5 Memory ports (`state/memory.ts`)

`TaskMemoryPort` (postgres, keyed by `company.id`) and `LongTermMemoryPort`
(graphDB relationships + vectorDB recall) are the seams every feature targets.
GTM007 ships in-memory fakes; durable adapters land in the mem lane.

---

## Authoring rules for downstream lanes

- Import every shared shape from `app/src/index.ts`; never re-declare it.
- Mutate state only through a `ProposedActionDiff` + `ctx.recordDiff`.
- Any send/book/sign goes through a `GATED_ACTION` → HITL interrupt → `resume`.
- Keep loops bounded; never remove a stop ceiling.
- Tests run OFFLINE: stub the model and MCP tools; use the in-memory stores.
- Do not self-mark a feature passing (C002/C013) — an independent verifier does.
