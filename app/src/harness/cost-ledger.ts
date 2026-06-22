/**
 * Cost ledger (Shared Contract §2.8). Every priced unit — LLM tokens, tool
 * calls, MCP calls — is recorded here, and the per-run total feeds the
 * `cost_ceiling` stop condition. `ctx.addCost` writes the ledger AND the live
 * counter in the same call so the two never drift.
 */
import type { AgentId } from "../agents/types.js";

export const COST_KINDS = ["llm", "tool", "mcp"] as const;
export type CostKind = (typeof COST_KINDS)[number];

export interface CostEvent {
  runId: string;
  agentId: AgentId;
  kind: CostKind;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  usd: number;
  ts: string;
}

export interface CostLedger {
  record(e: CostEvent): void;
  total(runId: string): number;
}

export class InMemoryCostLedger implements CostLedger {
  private events: CostEvent[] = [];
  record(e: CostEvent): void {
    this.events.push(e);
  }
  total(runId: string): number {
    return this.events
      .filter((e) => e.runId === runId)
      .reduce((s, e) => s + e.usd, 0);
  }
}
