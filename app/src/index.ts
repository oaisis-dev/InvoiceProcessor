/**
 * GTM harness — public contract surface.
 *
 * This is the single import root every downstream GTM feature (GTM008–018)
 * pulls the Shared Contract from. Re-export only; the shapes are owned by their
 * source modules and MUST NOT be redefined elsewhere.
 */
export const version = "0.0.1";

export * from "./state/gtm-state.js";
export * from "./state/memory.js";
export * from "./agents/types.js";
export * from "./harness/diff.js";
export * from "./harness/validator.js";
export * from "./harness/trajectory.js";
export * from "./harness/cost-ledger.js";
export * from "./orchestrator/stop-conditions.js";
export * from "./orchestrator/hitl.js";
export * from "./orchestrator/registry.js";
export * from "./orchestrator/graph.js";
