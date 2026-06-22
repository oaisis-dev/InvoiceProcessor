/**
 * The proposed-action diff — the ONE unit every node funnels through to mutate
 * state (Shared Contract §1.2). A node never writes `GTMState` directly; it
 * drafts a `ProposedActionDiff`, hands it to `ctx.recordDiff`, and the loop
 * validates → (gates) → applies it. `apply` is a pure state→state transition so
 * the same diff can be previewed in a HITL interrupt and applied on resume.
 */
import type { AgentId } from "../agents/types.js";
import type { GTMState, RiskLevel } from "../state/gtm-state.js";

export interface ProposedActionDiff {
  /** Stable id for this diff within a run. */
  id: string;
  /** Dotted verb, e.g. `outbound.send_email`, `icp.score`. The `family.verb` form. */
  action: string;
  /** Owning agent (optional at draft time; filled by the registry in GTM008+). */
  agentId?: AgentId;
  /** Human-readable one-liner for the trajectory / approval UI. */
  summary: string;
  riskLevel: RiskLevel;
  /** Explicit per-diff approval flag (independent of the gated-action table). */
  requiresApproval: boolean;
  /** Pure transition applied once the diff clears validation and any gate. */
  apply: (state: GTMState) => GTMState;
}

/** Immutable record of a diff that was actually applied to state. */
export interface DiffRecord {
  id: string;
  action: string;
  summary: string;
  riskLevel: RiskLevel;
  agentId?: AgentId;
  appliedAt: string;
}

export function toDiffRecord(diff: ProposedActionDiff, appliedAt: string): DiffRecord {
  return {
    id: diff.id,
    action: diff.action,
    summary: diff.summary,
    riskLevel: diff.riskLevel,
    agentId: diff.agentId,
    appliedAt,
  };
}
