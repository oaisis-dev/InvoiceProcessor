/**
 * Deterministic diff validators (Shared Contract §1.2). Safety / business rules
 * live HERE as testable code, never only in a prompt. `runValidators` AND-folds
 * every validator: a single failure rejects the diff with the collected reasons,
 * which the loop surfaces as `{status:"validation_failure"}`.
 */
import type { ProposedActionDiff } from "./diff.js";
import type { GTMState } from "../state/gtm-state.js";

export interface ValidationResult {
  ok: boolean;
  reasons: string[];
}

export type Validator = (
  diff: ProposedActionDiff,
  state: GTMState,
) => ValidationResult;

export const ok: ValidationResult = { ok: true, reasons: [] };

export function reject(...reasons: string[]): ValidationResult {
  return { ok: false, reasons };
}

/** AND-fold: accept only if every validator accepts; aggregate all reasons. */
export function runValidators(
  validators: readonly Validator[],
  diff: ProposedActionDiff,
  state: GTMState,
): ValidationResult {
  const reasons: string[] = [];
  for (const v of validators) {
    const r = v(diff, state);
    if (!r.ok) reasons.push(...r.reasons);
  }
  return reasons.length === 0 ? ok : { ok: false, reasons };
}

/** Thrown from `ctx.recordDiff` when a drafted diff fails validation. */
export class ValidationRejection extends Error {
  readonly reasons: string[];
  constructor(reasons: string[]) {
    super(`diff rejected: ${reasons.join("; ")}`);
    this.name = "ValidationRejection";
    this.reasons = reasons;
  }
}
