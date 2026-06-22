/**
 * Bounded-loop stop conditions (Shared Contract §2.4 / guardrail C010).
 *
 * These ceilings are FIXED defaults. Per C010/C012 a caller may only TIGHTEN
 * them (lower a ceiling), never remove a ceiling — every run is bounded in
 * iterations, tool calls, and dollars.
 */
export interface StopConditions {
  maxIterations: number;
  maxToolCalls: number;
  costCeilingUsd: number;
}

export const DEFAULT_STOP_CONDITIONS: StopConditions = {
  maxIterations: 8,
  maxToolCalls: 30,
  costCeilingUsd: 1.0,
};

export type StopCode =
  | "max_iterations"
  | "max_tool_calls"
  | "cost_ceiling"
  | "success"
  | "validation_failure";

export interface StopReason {
  code: StopCode;
  message: string;
}

/** Live counters mutated by the run loop and the node context. */
export interface RunCounters {
  iterationCount: number;
  toolCallCount: number;
  estimatedCostUsd: number;
}

export function freshCounters(): RunCounters {
  return { iterationCount: 0, toolCallCount: 0, estimatedCostUsd: 0 };
}

/**
 * Merge a partial override over the defaults, clamping each ceiling so it can
 * only be tightened, never loosened past the FIXED default (C012).
 */
export function resolveStopConditions(
  override?: Partial<StopConditions>,
): StopConditions {
  if (!override) return { ...DEFAULT_STOP_CONDITIONS };
  return {
    maxIterations: Math.min(
      DEFAULT_STOP_CONDITIONS.maxIterations,
      override.maxIterations ?? DEFAULT_STOP_CONDITIONS.maxIterations,
    ),
    maxToolCalls: Math.min(
      DEFAULT_STOP_CONDITIONS.maxToolCalls,
      override.maxToolCalls ?? DEFAULT_STOP_CONDITIONS.maxToolCalls,
    ),
    costCeilingUsd: Math.min(
      DEFAULT_STOP_CONDITIONS.costCeilingUsd,
      override.costCeilingUsd ?? DEFAULT_STOP_CONDITIONS.costCeilingUsd,
    ),
  };
}

/** Returns the first breached ceiling, or null if the loop may proceed. */
export function checkStopConditions(
  counters: RunCounters,
  conditions: StopConditions,
): StopReason | null {
  if (counters.iterationCount >= conditions.maxIterations) {
    return {
      code: "max_iterations",
      message: `iteration ceiling reached (${conditions.maxIterations})`,
    };
  }
  if (counters.toolCallCount >= conditions.maxToolCalls) {
    return {
      code: "max_tool_calls",
      message: `tool-call ceiling reached (${conditions.maxToolCalls})`,
    };
  }
  if (counters.estimatedCostUsd >= conditions.costCeilingUsd) {
    return {
      code: "cost_ceiling",
      message: `cost ceiling reached ($${conditions.costCeilingUsd})`,
    };
  }
  return null;
}
