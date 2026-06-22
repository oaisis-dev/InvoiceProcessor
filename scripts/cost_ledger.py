#!/usr/bin/env python3
"""GTM cost-ledger helper — bounded-loop cost ceiling (Shared Contract §2.4/§2.8).

Mirrors `DEFAULT_STOP_CONDITIONS.costCeilingUsd` from
`app/src/orchestrator/stop-conditions.ts`. The TypeScript run loop is the
runtime source of truth; this module is the offline/CI-side accountant used by
scripts and evals to total a run's spend and decide whether the cost ceiling has
been breached. It performs NO LLM/network/MCP calls.

Usage (programmatic):
    from scripts.cost_ledger import CostLedger, COST_CEILING_USD
    ledger = CostLedger()
    ledger.record(kind="llm", usd=0.3, run_id="run_1")
    ledger.exceeded("run_1")        # -> False
"""
from __future__ import annotations

from dataclasses import dataclass, field

# Keep in lockstep with DEFAULT_STOP_CONDITIONS in stop-conditions.ts.
MAX_ITERATIONS = 8
MAX_TOOL_CALLS = 30
COST_CEILING_USD = 1.0

COST_KINDS = ("llm", "tool", "mcp")


@dataclass(frozen=True)
class CostEvent:
    run_id: str
    kind: str
    usd: float
    agent_id: str | None = None
    model: str | None = None

    def __post_init__(self) -> None:
        if self.kind not in COST_KINDS:
            raise ValueError(f"unknown cost kind {self.kind!r}; expected one of {COST_KINDS}")
        if self.usd < 0:
            raise ValueError("cost usd must be non-negative")


@dataclass
class CostLedger:
    """In-memory cost accountant; total per run feeds the cost ceiling."""

    ceiling_usd: float = COST_CEILING_USD
    events: list[CostEvent] = field(default_factory=list)

    def record(self, *, kind: str, usd: float, run_id: str,
               agent_id: str | None = None, model: str | None = None) -> CostEvent:
        event = CostEvent(run_id=run_id, kind=kind, usd=usd, agent_id=agent_id, model=model)
        self.events.append(event)
        return event

    def total(self, run_id: str) -> float:
        return sum(e.usd for e in self.events if e.run_id == run_id)

    def remaining(self, run_id: str) -> float:
        return max(0.0, self.ceiling_usd - self.total(run_id))

    def exceeded(self, run_id: str) -> bool:
        """True once spend reaches the ceiling — matches the loop's `>=` test."""
        return self.total(run_id) >= self.ceiling_usd


if __name__ == "__main__":
    demo = CostLedger()
    demo.record(kind="llm", usd=0.4, run_id="demo")
    demo.record(kind="mcp", usd=0.4, run_id="demo")
    print(f"total=${demo.total('demo'):.2f} ceiling=${demo.ceiling_usd:.2f} "
          f"exceeded={demo.exceeded('demo')}")
