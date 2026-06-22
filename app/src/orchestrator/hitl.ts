/**
 * Human-in-the-loop gate (Shared Contract §2.6). The compliance/approval lane
 * interrupts the loop before any send/book/sign action. `GATED_ACTIONS` is the
 * FIXED set of dotted verbs that may never execute without an `approve`/`edit`
 * decision; CAN-SPAM/CASL and real-calendar-only rules ride on top in GTM008+.
 */
import type { ProposedActionDiff } from "../harness/diff.js";
import type { GTMState } from "../state/gtm-state.js";

export const GATED_ACTIONS = [
  "outbound.send_email",
  "outbound.send_smartlead",
  "followup.send_touch",
  "booking.create_event",
  "booking.route_to_ae",
  "proposal.send_document",
  "proposal.request_signature",
] as const;
export type GatedAction = (typeof GATED_ACTIONS)[number];

export function isGatedAction(action: string): action is GatedAction {
  return (GATED_ACTIONS as readonly string[]).includes(action);
}

export const APPROVAL_DECISIONS = ["approve", "reject", "edit"] as const;
export type ApprovalDecisionKind = (typeof APPROVAL_DECISIONS)[number];

export interface InterruptRequest {
  interruptId: string;
  action: string;
  diff: ProposedActionDiff;
  state: GTMState;
  reason: string;
  createdAt: string;
}

export type ApprovalDecision =
  | { interruptId: string; decision: "approve"; approver: string; decidedAt: string }
  | {
      interruptId: string;
      decision: "reject";
      approver: string;
      decidedAt: string;
      reason: string;
    }
  | {
      interruptId: string;
      decision: "edit";
      approver: string;
      decidedAt: string;
      editedPayload: unknown;
    };

/** A node either completes (optionally routing on) or raises an interrupt. */
export type NodeOutcome =
  | { kind: "completed"; state: GTMState; nextNode?: string }
  | { kind: "interrupt"; request: InterruptRequest };

export interface HitlStore {
  enqueue(req: InterruptRequest): Promise<void>;
  resolve(id: string): Promise<ApprovalDecision | null>;
}

export class InMemoryHitlStore implements HitlStore {
  private queue = new Map<string, InterruptRequest>();
  private decisions = new Map<string, ApprovalDecision>();

  async enqueue(req: InterruptRequest): Promise<void> {
    this.queue.set(req.interruptId, req);
  }
  async resolve(id: string): Promise<ApprovalDecision | null> {
    return this.decisions.get(id) ?? null;
  }

  // test-only helpers; not part of the contract surface
  decide(d: ApprovalDecision): void {
    this.decisions.set(d.interruptId, d);
  }
  pending(): InterruptRequest[] {
    return [...this.queue.values()].filter((r) => !this.decisions.has(r.interruptId));
  }
}
