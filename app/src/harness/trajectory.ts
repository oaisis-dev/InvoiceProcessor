/**
 * Trajectory log (Shared Contract §2.7) — the SWE-agent-style step record the
 * harness emits for every inspect → draft → validate → execute move. Powers
 * obs/evals and the dashboard stream. In-memory here; a durable sink arrives in
 * the obs lane.
 */
import type { AgentId } from "../agents/types.js";
import type { ProposedActionDiff } from "./diff.js";
import type { ValidationResult } from "./validator.js";

export const TRAJECTORY_PHASES = [
  "inspect",
  "find_signals",
  "open_sources",
  "extract",
  "score_confidence",
  "update_graph",
  "draft_action",
  "validate",
  "inspect_risks",
  "patch",
  "retest",
  "execute",
  "request_approval",
] as const;
export type TrajectoryPhase = (typeof TRAJECTORY_PHASES)[number];

export interface TrajectoryEntry {
  id: string;
  runId: string;
  agentId: AgentId;
  node: string;
  step: number;
  phase: TrajectoryPhase;
  input?: unknown;
  output?: unknown;
  diff?: ProposedActionDiff;
  validation?: ValidationResult;
  toolCalls: number;
  costUsd: number;
  ts: string;
}

export interface TrajectoryLogger {
  log(entry: TrajectoryEntry): void;
  entries(runId: string): TrajectoryEntry[];
}

export class InMemoryTrajectoryLogger implements TrajectoryLogger {
  private store: TrajectoryEntry[] = [];
  log(entry: TrajectoryEntry): void {
    this.store.push(entry);
  }
  entries(runId: string): TrajectoryEntry[] {
    return this.store.filter((e) => e.runId === runId);
  }
}
