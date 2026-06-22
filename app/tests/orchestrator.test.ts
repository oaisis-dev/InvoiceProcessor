/**
 * GTM007 orchestrator skeleton — OFFLINE test suite.
 *
 * No LLM / network / MCP is touched: every node is an in-test closure and all
 * stores are the in-memory implementations. Run: `npm --prefix app run test:orchestrator`.
 */
import { describe, it, expect } from "vitest";

import {
  GTMStateSchema,
  type GTMState,
  createGTMGraph,
  type NodeFn,
  type ProposedActionDiff,
  type Validator,
  reject,
  ok,
  isGatedAction,
  InMemoryHitlStore,
  type InterruptRequest,
  InMemoryCostLedger,
  InMemoryTrajectoryLogger,
  GTMRegistry,
  type AgentNode,
  type FeatureRegister,
  InMemoryTaskMemory,
  DEFAULT_STOP_CONDITIONS,
} from "../src/index.js";

/* ── fixtures ─────────────────────────────────────────────────────────────── */

const rawBase = {
  company: { id: "co_1", name: "Acme Robotics", domain: "acme.example", segment: "smb" },
  icpFit: { score: 0.82, fit: "strong", confidence: 0.71 },
  contacts: [
    { id: "ct_1", name: "Dana Lopez", title: "VP Ops", stakeholderType: "economic", optedOut: false },
  ],
  signals: [
    { id: "sg_1", kind: "hiring", summary: "Posted 3 ops roles", confidence: 0.6 },
  ],
  outreachPlan: {
    status: "draft",
    steps: [{ order: 0, channel: "email", action: "intro", touch: 1, sent: false }],
    claimsGrounded: true,
    qualityGatePassed: false,
  },
  emailThread: null,
  calendarStatus: { status: "none" },
  projectScope: null,
  nextAction: null,
  approvalRequired: false,
};

const baseState: GTMState = GTMStateSchema.parse(rawBase);

function makeDiff(over: Partial<ProposedActionDiff> & { action: string }): ProposedActionDiff {
  return {
    id: over.id ?? `d-${over.action}`,
    action: over.action,
    summary: over.summary ?? over.action,
    riskLevel: over.riskLevel ?? "low",
    requiresApproval: over.requiresApproval ?? false,
    apply: over.apply ?? ((s) => s),
    agentId: over.agentId,
  };
}

const criticalRiskValidator: Validator = (diff) =>
  diff.riskLevel === "critical" ? reject("risk is critical; manual review required") : ok;

const approvalRequiredValidator: Validator = (diff, state) =>
  diff.requiresApproval && !state.approvalRequired
    ? reject("diff requires approval but state is not approved")
    : ok;

const gatedSendDiff = makeDiff({
  action: "outbound.send_email",
  riskLevel: "medium",
  requiresApproval: true,
  summary: "Send intro email",
  agentId: "outbound_execution",
  apply: (s) => ({ ...s, approvalRequired: true }),
});

/* ── existing cases (the substrate's baseline) ───────────────────────────── */

describe("stop conditions (bounded loop, C010)", () => {
  it("T1 stops on max_iterations", async () => {
    const noop: NodeFn = async (state) => ({ state, nextNode: "noop" });
    const compiled = createGTMGraph()
      .addNode("noop", noop)
      .setEntryPoint("noop")
      .compile({ stopConditions: { maxIterations: 3 } });
    const r = await compiled.invoke(baseState);
    expect(r.status).toBe("stopped");
    if (r.status === "stopped") expect(r.reason.code).toBe("max_iterations");
    expect(r.counters.iterationCount).toBeGreaterThanOrEqual(3);
  });

  it("T2 stops on max_tool_calls", async () => {
    const toolHeavy: NodeFn = async (state, ctx) => {
      ctx.incrementToolCalls(3);
      return { state, nextNode: "toolHeavy" };
    };
    const compiled = createGTMGraph()
      .addNode("toolHeavy", toolHeavy)
      .setEntryPoint("toolHeavy")
      .compile({ stopConditions: { maxToolCalls: 2 } });
    const r = await compiled.invoke(baseState);
    expect(r.status).toBe("stopped");
    if (r.status === "stopped") expect(r.reason.code).toBe("max_tool_calls");
  });

  it("T3 stops on cost_ceiling", async () => {
    const costly: NodeFn = async (state, ctx) => {
      ctx.addCost(0.6);
      return { state, nextNode: "costly" };
    };
    const compiled = createGTMGraph()
      .addNode("costly", costly)
      .setEntryPoint("costly")
      .compile({ stopConditions: { costCeilingUsd: 0.5 } });
    const r = await compiled.invoke(baseState);
    expect(r.status).toBe("stopped");
    if (r.status === "stopped") expect(r.reason.code).toBe("cost_ceiling");
  });
});

describe("validation (deterministic checks)", () => {
  it("T4 rejects a critical-risk diff", async () => {
    const node: NodeFn = async (state, ctx) => {
      ctx.recordDiff(makeDiff({ action: "icp.score", riskLevel: "critical" }));
      return { state };
    };
    const compiled = createGTMGraph()
      .addNode("n", node)
      .addValidator(criticalRiskValidator)
      .setEntryPoint("n")
      .compile();
    const r = await compiled.invoke(baseState);
    expect(r.status).toBe("validation_failure");
    if (r.status === "validation_failure") {
      expect(r.reasons.join(" ")).toMatch(/critical/i);
    }
  });

  it("T5 rejects an approval-required diff over an unapproved state", async () => {
    const node: NodeFn = async (state, ctx) => {
      ctx.recordDiff(makeDiff({ action: "icp.score", requiresApproval: true }));
      return { state };
    };
    const compiled = createGTMGraph()
      .addNode("n", node)
      .addValidator(approvalRequiredValidator)
      .setEntryPoint("n")
      .compile();
    const r = await compiled.invoke(baseState);
    expect(r.status).toBe("validation_failure");
    if (r.status === "validation_failure") {
      expect(r.reasons.join(" ")).toMatch(/approval/i);
    }
  });

  it("T6 applies a valid low-risk diff", async () => {
    const node: NodeFn = async (state, ctx) => {
      ctx.recordDiff(
        makeDiff({ action: "icp.score", apply: (s) => ({ ...s, approvalRequired: true }) }),
      );
      return { state };
    };
    const compiled = createGTMGraph()
      .addNode("n", node)
      .addValidator(criticalRiskValidator)
      .setEntryPoint("n")
      .compile();
    const r = await compiled.invoke(baseState);
    expect(r.status).toBe("ok");
    expect(r.state.approvalRequired).toBe(true);
  });
});

/* ── widened state ───────────────────────────────────────────────────────── */

describe("state contract", () => {
  it("T7 parses the widened baseState", () => {
    const parsed = GTMStateSchema.safeParse(rawBase);
    expect(parsed.success).toBe(true);
  });

  it("keeps exactly the 10 top-level keys", () => {
    expect(Object.keys(GTMStateSchema.shape).sort()).toEqual(
      [
        "approvalRequired",
        "calendarStatus",
        "company",
        "contacts",
        "emailThread",
        "icpFit",
        "nextAction",
        "outreachPlan",
        "projectScope",
        "signals",
      ].sort(),
    );
  });
});

/* ── HITL interrupt + resume ─────────────────────────────────────────────── */

describe("HITL gate (one-true diff path)", () => {
  it("T8 interrupts when a node raises a gated diff", async () => {
    const hitl = new InMemoryHitlStore();
    const node: NodeFn = async (state) => {
      const request: InterruptRequest = {
        interruptId: "int_1",
        action: gatedSendDiff.action,
        diff: gatedSendDiff,
        state,
        reason: "send requires approval",
        createdAt: new Date().toISOString(),
      };
      return { kind: "interrupt", request };
    };
    const compiled = createGTMGraph().addNode("send", node).setEntryPoint("send").compile({ hitl });
    const r = await compiled.invoke(baseState);
    expect(r.status).toBe("interrupted");
    if (r.status === "interrupted") expect(r.request.action).toBe("outbound.send_email");
    expect(hitl.pending().length).toBe(1);
  });

  it("T9 defense-in-depth: gated diff reaching drain is not applied", async () => {
    const node: NodeFn = async (state, ctx) => {
      ctx.recordDiff(gatedSendDiff); // gated, but node forgets to return an interrupt
      return { state };
    };
    const compiled = createGTMGraph().addNode("send", node).setEntryPoint("send").compile();
    const r = await compiled.invoke(baseState);
    expect(r.status).toBe("interrupted");
    expect(r.diffLog.find((d) => d.action === "outbound.send_email")).toBeUndefined();
  });

  it("T10 resume approve applies the diff and logs execute", async () => {
    const node: NodeFn = async (state) => ({
      kind: "interrupt",
      request: {
        interruptId: "int_1",
        action: gatedSendDiff.action,
        diff: gatedSendDiff,
        state,
        reason: "send",
        createdAt: new Date().toISOString(),
      },
    });
    const compiled = createGTMGraph().addNode("send", node).setEntryPoint("send").compile();
    const interrupted = await compiled.invoke(baseState);
    const resumed = await compiled.resume(
      interrupted.state,
      { interruptId: "int_1", decision: "approve", approver: "chris", decidedAt: new Date().toISOString() },
      gatedSendDiff,
    );
    expect(resumed.status).toBe("ok");
    expect(resumed.trajectory.some((t) => t.phase === "execute")).toBe(true);
  });

  it("T11 resume reject drops the diff and leaves state unchanged", async () => {
    const compiled = createGTMGraph().addNode("send", async (s) => ({ state: s })).setEntryPoint("send").compile();
    const resumed = await compiled.resume(
      baseState,
      {
        interruptId: "int_1",
        decision: "reject",
        approver: "chris",
        decidedAt: new Date().toISOString(),
        reason: "CAN-SPAM: contact opted out",
      },
      gatedSendDiff,
    );
    expect(resumed.status).toBe("ok");
    expect(resumed.state.approvalRequired).toBe(false); // apply never ran
    const rej = resumed.trajectory.find((t) => t.phase === "request_approval");
    expect(rej?.validation?.ok).toBe(false);
  });

  it("T12 resume edit re-validates then applies", async () => {
    const compiled = createGTMGraph()
      .addNode("send", async (s) => ({ state: s }))
      .addValidator(criticalRiskValidator) // passes for medium-risk send
      .setEntryPoint("send")
      .compile();
    const resumed = await compiled.resume(
      baseState,
      {
        interruptId: "int_1",
        decision: "edit",
        approver: "chris",
        decidedAt: new Date().toISOString(),
        editedPayload: { subject: "Edited subject" },
      },
      gatedSendDiff,
    );
    expect(resumed.status).toBe("ok");
    expect(resumed.trajectory.some((t) => t.phase === "execute")).toBe(true);
  });
});

/* ── cost ledger + trajectory ────────────────────────────────────────────── */

describe("cost ledger & trajectory", () => {
  it("T13 addCost writes ledger and counter in one call", async () => {
    const ledger = new InMemoryCostLedger();
    const node: NodeFn = async (state, ctx) => {
      ctx.addCost(0.3);
      return { state };
    };
    const compiled = createGTMGraph()
      .addNode("gtm_orchestrator", node)
      .setEntryPoint("gtm_orchestrator")
      .compile({ runId: "run_13", costLedger: ledger });
    const r = await compiled.invoke(baseState);
    expect(r.status).toBe("ok");
    expect(ledger.total("run_13")).toBeCloseTo(0.3);
    expect(r.counters.estimatedCostUsd).toBeCloseTo(0.3);
  });

  it("T14 cost ceiling halts and ledger reflects spend", async () => {
    const ledger = new InMemoryCostLedger();
    const node: NodeFn = async (state, ctx) => {
      ctx.addCost(0.4);
      ctx.addCost(0.4);
      return { state, nextNode: "gtm_orchestrator" };
    };
    const compiled = createGTMGraph()
      .addNode("gtm_orchestrator", node)
      .setEntryPoint("gtm_orchestrator")
      .compile({ runId: "run_14", costLedger: ledger, stopConditions: { costCeilingUsd: 0.5 } });
    const r = await compiled.invoke(baseState);
    expect(r.status).toBe("stopped");
    if (r.status === "stopped") expect(r.reason.code).toBe("cost_ceiling");
    expect(ledger.total("run_14")).toBeGreaterThanOrEqual(0.4);
  });

  it("T15 ctx.log fills id/runId/ts", async () => {
    const node: NodeFn = async (state, ctx) => {
      ctx.log({
        agentId: "gtm_orchestrator",
        node: "n",
        step: 0,
        phase: "draft_action",
        toolCalls: 0,
        costUsd: 0,
      });
      return { state };
    };
    const compiled = createGTMGraph()
      .addNode("gtm_orchestrator", node)
      .setEntryPoint("gtm_orchestrator")
      .compile({ runId: "run_15" });
    const r = await compiled.invoke(baseState);
    const entry = r.trajectory.find((t) => t.phase === "draft_action");
    expect(entry).toBeDefined();
    expect(entry?.runId).toBe("run_15");
    expect(entry?.id).toBeTruthy();
    expect(entry?.ts).toBeTruthy();
  });
});

/* ── registry ownership ──────────────────────────────────────────────────── */

function agentNode(over: Partial<AgentNode> & { id: AgentNode["id"] }): AgentNode {
  return {
    id: over.id,
    description: over.description ?? "test agent",
    node: over.node ?? (async (s, ctx) => {
      ctx.log({ agentId: over.id, node: over.id, step: 0, phase: "inspect", toolCalls: 0, costUsd: 0 });
      return { state: s };
    }),
    permissions: over.permissions ?? [],
    emittableActions: over.emittableActions ?? [],
  };
}

describe("registry assembly (Shared Contract §4)", () => {
  it("T16 builds a graph and runs the registered agent", async () => {
    const feature: FeatureRegister = (reg) => {
      reg.addAgent(agentNode({ id: "icp_research" }));
      reg.addEdge("lead_discovery", "meeting_booking"); // exercises edge API, not traversed
      reg.setEntry("icp_research");
    };
    const graph = new GTMRegistry().build([feature]);
    const r = await graph.compile({ runId: "run_16" }).invoke(baseState);
    expect(r.status).toBe("ok");
    expect(r.trajectory.length).toBeGreaterThanOrEqual(1);
  });

  it("T17 rejects an unknown agent id", () => {
    expect(() =>
      new GTMRegistry().addAgent(agentNode({ id: "bogus" as AgentNode["id"] })),
    ).toThrow(/Unknown AgentId/);
  });

  it("T18 rejects a gated action without a covering write permission", () => {
    const reg = new GTMRegistry();
    reg.addAgent(
      agentNode({
        id: "project_scoping",
        emittableActions: ["proposal.send_document"],
        permissions: [{ server: "pandadoc", tool: "read", scope: "read", gated: false }],
      }),
    );
    expect(() => reg.assertOwnership()).toThrow(/without a covering write permission/);
  });

  it("T19 rejects a duplicate agent", () => {
    const reg = new GTMRegistry();
    reg.addAgent(agentNode({ id: "icp_research" }));
    expect(() => reg.addAgent(agentNode({ id: "icp_research" }))).toThrow(/Duplicate agent/);
  });

  it("allows a gated action backed by a covering write permission", () => {
    const reg = new GTMRegistry();
    reg.addAgent(
      agentNode({
        id: "outbound_execution",
        emittableActions: ["outbound.send_email"],
        permissions: [{ server: "gmail", tool: "send_email", scope: "write", gated: true }],
      }),
    );
    expect(() => reg.assertOwnership()).not.toThrow();
  });
});

/* ── misc contract surface ───────────────────────────────────────────────── */

describe("contract helpers", () => {
  it("T20 isGatedAction classifies dotted verbs", () => {
    expect(isGatedAction("outbound.send_email")).toBe(true);
    expect(isGatedAction("icp.research")).toBe(false);
  });

  it("T21 task memory round-trips a GTMState", async () => {
    const mem = new InMemoryTaskMemory();
    await mem.save(baseState.company.id, baseState);
    const loaded = await mem.load(baseState.company.id);
    expect(loaded).toEqual(baseState);
  });

  it("keeps the bounded-loop defaults fixed", () => {
    expect(DEFAULT_STOP_CONDITIONS).toEqual({ maxIterations: 8, maxToolCalls: 30, costCeilingUsd: 1.0 });
  });

  // trajectory logger is exported and usable standalone
  it("exposes an in-memory trajectory logger", () => {
    const log = new InMemoryTrajectoryLogger();
    log.log({
      id: "e1",
      runId: "r",
      agentId: "gtm_orchestrator",
      node: "n",
      step: 0,
      phase: "inspect",
      toolCalls: 0,
      costUsd: 0,
      ts: new Date().toISOString(),
    });
    expect(log.entries("r").length).toBe(1);
  });
});
