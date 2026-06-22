/**
 * The GTM orchestrator run loop (Shared Contract §1.1–§1.3) — the one-true path
 * every feature lane plugs into. It owns:
 *   • the bounded run loop (check-stop → run-node → classify → drain → advance),
 *   • the one-true diff path (recordDiff → validate → gate → apply),
 *   • the HITL interrupt + resume cycle,
 *   • cost-ledger / trajectory wiring.
 *
 * It ships NO domain nodes — those arrive in GTM008+. Nodes are plain functions
 * `(state, ctx) => NodeReturn`; they mutate state ONLY by drafting diffs.
 */
import { randomUUID } from "node:crypto";

import type { GTMState } from "../state/gtm-state.js";
import type { ProposedActionDiff, DiffRecord } from "../harness/diff.js";
import { toDiffRecord } from "../harness/diff.js";
import type { Validator, ValidationResult } from "../harness/validator.js";
import { runValidators, ValidationRejection } from "../harness/validator.js";
import type { StopConditions, StopReason, RunCounters } from "./stop-conditions.js";
import {
  checkStopConditions,
  freshCounters,
  resolveStopConditions,
} from "./stop-conditions.js";
import type {
  HitlStore,
  InterruptRequest,
  NodeOutcome,
  ApprovalDecision,
} from "./hitl.js";
import { InMemoryHitlStore, isGatedAction } from "./hitl.js";
import type { TrajectoryLogger, TrajectoryEntry } from "../harness/trajectory.js";
import { InMemoryTrajectoryLogger } from "../harness/trajectory.js";
import type { CostLedger } from "../harness/cost-ledger.js";
import { InMemoryCostLedger } from "../harness/cost-ledger.js";
import type { AgentId } from "../agents/types.js";

export type { GTMState };

/** Legacy/simple node return: new state plus an optional explicit next node. */
export interface NodeResult {
  state: GTMState;
  nextNode?: string;
}

/** A node may return a bare `NodeResult` or a full `NodeOutcome` (with interrupt). */
export type NodeReturn = NodeResult | NodeOutcome;

export type NodeFn = (state: GTMState, ctx: NodeContext) => Promise<NodeReturn>;

export interface NodeContext {
  /** Draft a diff: validates immediately (throws `ValidationRejection`), then queues it. */
  recordDiff(diff: ProposedActionDiff): void;
  incrementToolCalls(n?: number): void;
  /** Records cost to the ledger AND the live counter in the same call. */
  addCost(usd: number): void;
  /** Append a trajectory entry; `id`/`runId`/`ts` are filled by the loop. */
  log(entry: Omit<TrajectoryEntry, "id" | "runId" | "ts">): void;
  readonly runId: string;
}

export interface CompileOptions {
  runId?: string;
  hitl?: HitlStore;
  trajectory?: TrajectoryLogger;
  costLedger?: CostLedger;
  stopConditions?: Partial<StopConditions>;
}

export type RunResult =
  | {
      status: "ok";
      state: GTMState;
      diffLog: DiffRecord[];
      trajectory: TrajectoryEntry[];
      counters: RunCounters;
    }
  | {
      status: "stopped";
      reason: StopReason;
      state: GTMState;
      diffLog: DiffRecord[];
      trajectory: TrajectoryEntry[];
      counters: RunCounters;
    }
  | {
      status: "validation_failure";
      reasons: string[];
      state: GTMState;
      diffLog: DiffRecord[];
      trajectory: TrajectoryEntry[];
      counters: RunCounters;
    }
  | {
      status: "interrupted";
      request: InterruptRequest;
      state: GTMState;
      diffLog: DiffRecord[];
      trajectory: TrajectoryEntry[];
      counters: RunCounters;
    };

function isNodeOutcome(r: NodeReturn): r is NodeOutcome {
  return "kind" in r;
}

function asAgentId(node: string, diff?: ProposedActionDiff): AgentId {
  return (diff?.agentId ?? (node as AgentId)) as AgentId;
}

/** Builder for the single GTM graph. Features register nodes/edges/validators. */
export class GTMStateGraph {
  private nodes = new Map<string, NodeFn>();
  private edges = new Map<string, string>();
  private validators: Validator[] = [];
  private entry: string | null = null;

  addNode(name: string, fn: NodeFn): this {
    this.nodes.set(name, fn);
    return this;
  }
  addEdge(from: string, to: string): this {
    this.edges.set(from, to);
    return this;
  }
  addValidator(v: Validator): this {
    this.validators.push(v);
    return this;
  }
  setEntryPoint(node: string): this {
    this.entry = node;
    return this;
  }

  compile(opts: CompileOptions = {}): CompiledGraph {
    if (this.entry === null) throw new Error("graph has no entry point");
    if (!this.nodes.has(this.entry)) {
      throw new Error(`entry point '${this.entry}' is not a registered node`);
    }
    return new CompiledGraph(
      this.nodes,
      this.edges,
      this.validators,
      this.entry,
      {
        runId: opts.runId ?? randomUUID(),
        hitl: opts.hitl ?? new InMemoryHitlStore(),
        trajectory: opts.trajectory ?? new InMemoryTrajectoryLogger(),
        costLedger: opts.costLedger ?? new InMemoryCostLedger(),
        conditions: resolveStopConditions(opts.stopConditions),
      },
    );
  }
}

interface ResolvedOptions {
  runId: string;
  hitl: HitlStore;
  trajectory: TrajectoryLogger;
  costLedger: CostLedger;
  conditions: StopConditions;
}

export class CompiledGraph {
  readonly runId: string;

  constructor(
    private readonly nodes: Map<string, NodeFn>,
    private readonly edges: Map<string, string>,
    private readonly validators: Validator[],
    private readonly entry: string,
    private readonly opts: ResolvedOptions,
  ) {
    this.runId = opts.runId;
  }

  private logEntry(partial: Omit<TrajectoryEntry, "id" | "runId" | "ts">): void {
    this.opts.trajectory.log({
      ...partial,
      id: randomUUID(),
      runId: this.runId,
      ts: new Date().toISOString(),
    });
  }

  private result(
    partial:
      | Omit<Extract<RunResult, { status: "ok" }>, "trajectory" | "counters">
      | Omit<Extract<RunResult, { status: "stopped" }>, "trajectory" | "counters">
      | Omit<Extract<RunResult, { status: "validation_failure" }>, "trajectory" | "counters">
      | Omit<Extract<RunResult, { status: "interrupted" }>, "trajectory" | "counters">,
    counters: RunCounters,
  ): RunResult {
    return {
      ...partial,
      trajectory: this.opts.trajectory.entries(this.runId),
      counters,
    } as RunResult;
  }

  private makeInterrupt(diff: ProposedActionDiff, state: GTMState): InterruptRequest {
    return {
      interruptId: randomUUID(),
      action: diff.action,
      diff,
      state,
      reason: diff.requiresApproval
        ? "diff requires approval"
        : `action '${diff.action}' is HITL-gated`,
      createdAt: new Date().toISOString(),
    };
  }

  async invoke(initial: GTMState): Promise<RunResult> {
    const counters = freshCounters();
    const diffLog: DiffRecord[] = [];
    let state = initial;
    let current: string | null = this.entry;

    while (current !== null) {
      const stop = checkStopConditions(counters, this.opts.conditions);
      if (stop) return this.result({ status: "stopped", reason: stop, state, diffLog }, counters);

      const node: string = current;
      const nodeFn = this.nodes.get(node);
      if (!nodeFn) throw new Error(`unknown node '${node}'`);
      counters.iterationCount += 1;

      const pendingDiffs: ProposedActionDiff[] = [];
      const ctx: NodeContext = {
        runId: this.runId,
        recordDiff: (diff) => {
          const res: ValidationResult = runValidators(this.validators, diff, state);
          this.logEntry({
            agentId: asAgentId(node, diff),
            node,
            step: counters.iterationCount,
            phase: "validate",
            diff,
            validation: res,
            toolCalls: 0,
            costUsd: 0,
          });
          if (!res.ok) throw new ValidationRejection(res.reasons);
          pendingDiffs.push(diff);
        },
        incrementToolCalls: (n = 1) => {
          counters.toolCallCount += n;
        },
        addCost: (usd) => {
          counters.estimatedCostUsd += usd;
          this.opts.costLedger.record({
            runId: this.runId,
            agentId: node as AgentId,
            kind: "llm",
            usd,
            ts: new Date().toISOString(),
          });
        },
        log: (entry) => this.logEntry(entry),
      };

      let ret: NodeReturn;
      try {
        ret = await nodeFn(state, ctx);
      } catch (err) {
        if (err instanceof ValidationRejection) {
          return this.result(
            { status: "validation_failure", reasons: err.reasons, state, diffLog },
            counters,
          );
        }
        throw err;
      }

      const outcome: NodeOutcome = isNodeOutcome(ret)
        ? ret
        : { kind: "completed", state: ret.state, nextNode: ret.nextNode };

      if (outcome.kind === "interrupt") {
        await this.opts.hitl.enqueue(outcome.request);
        this.logEntry({
          agentId: asAgentId(node, outcome.request.diff),
          node,
          step: counters.iterationCount,
          phase: "request_approval",
          diff: outcome.request.diff,
          toolCalls: 0,
          costUsd: 0,
        });
        return this.result(
          { status: "interrupted", request: outcome.request, state, diffLog },
          counters,
        );
      }

      state = outcome.state;

      // Drain the one-true diff path. A gated / approval-required diff must NOT
      // be applied here — defense-in-depth synthesises an interrupt instead.
      for (const diff of pendingDiffs) {
        if (diff.requiresApproval || isGatedAction(diff.action)) {
          const request = this.makeInterrupt(diff, state);
          await this.opts.hitl.enqueue(request);
          this.logEntry({
            agentId: asAgentId(node, diff),
            node,
            step: counters.iterationCount,
            phase: "request_approval",
            diff,
            toolCalls: 0,
            costUsd: 0,
          });
          return this.result({ status: "interrupted", request, state, diffLog }, counters);
        }
        state = diff.apply(state);
        diffLog.push(toDiffRecord(diff, new Date().toISOString()));
        this.logEntry({
          agentId: asAgentId(node, diff),
          node,
          step: counters.iterationCount,
          phase: "draft_action",
          diff,
          toolCalls: 0,
          costUsd: 0,
        });
      }

      current = outcome.nextNode ?? this.edges.get(node) ?? null;
    }

    return this.result({ status: "ok", state, diffLog }, counters);
  }

  /**
   * Resume an interrupted run with a human decision (Shared Contract §1.2).
   * approve / edit → apply the diff (execute); reject → drop it. GTM008+ injects
   * the real MCP side effect; here `resume` only applies the diff transition.
   */
  async resume(
    state: GTMState,
    decision: ApprovalDecision,
    diff: ProposedActionDiff,
  ): Promise<RunResult> {
    const counters = freshCounters();
    const diffLog: DiffRecord[] = [];

    if (decision.decision === "reject") {
      this.logEntry({
        agentId: asAgentId(diff.action, diff),
        node: diff.action,
        step: 0,
        phase: "request_approval",
        diff,
        validation: { ok: false, reasons: [decision.reason] },
        toolCalls: 0,
        costUsd: 0,
      });
      return this.result({ status: "ok", state, diffLog }, counters);
    }

    // approve | edit — re-validate (edit may carry a changed payload) then apply.
    const res = runValidators(this.validators, diff, state);
    if (!res.ok) {
      return this.result(
        { status: "validation_failure", reasons: res.reasons, state, diffLog },
        counters,
      );
    }
    const next = diff.apply(state);
    diffLog.push(toDiffRecord(diff, new Date().toISOString()));
    this.logEntry({
      agentId: asAgentId(diff.action, diff),
      node: diff.action,
      step: 0,
      phase: "execute",
      diff,
      validation: res,
      toolCalls: 0,
      costUsd: 0,
    });
    return this.result({ status: "ok", state: next, diffLog }, counters);
  }
}

export function createGTMGraph(): GTMStateGraph {
  return new GTMStateGraph();
}
