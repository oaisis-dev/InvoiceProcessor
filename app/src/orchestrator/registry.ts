/**
 * Registry / graph assembly (Shared Contract §4). Each feature lane registers
 * its agents, edges, and validators; `build()` assembles the single graph and
 * asserts the ownership invariants that keep the series consistent:
 *   • every agent id is one of the FIXED `AGENT_IDS`,
 *   • no duplicate agents,
 *   • every gated action an agent emits is backed by a covering write permission.
 */
import { createGTMGraph, GTMStateGraph } from "./graph.js";
import type { AgentNode, AgentId } from "../agents/types.js";
import { isAgentId } from "../agents/types.js";
import type { Validator } from "../harness/validator.js";
import { isGatedAction } from "./hitl.js";

export interface Registry {
  addAgent(agent: AgentNode): void;
  addEdge(from: string, to: string): void;
  addValidator(v: Validator): void;
  setEntry(node: string): void;
}

export type FeatureRegister = (reg: Registry) => void;

export class GTMRegistry implements Registry {
  private agents = new Map<AgentId, AgentNode>();
  private edges: Array<[string, string]> = [];
  private validators: Validator[] = [];
  private entry: string | null = null;

  addAgent(agent: AgentNode): void {
    if (!isAgentId(agent.id)) throw new Error(`Unknown AgentId '${agent.id}'`);
    if (this.agents.has(agent.id)) throw new Error(`Duplicate agent '${agent.id}'`);
    this.agents.set(agent.id, agent);
  }
  addEdge(from: string, to: string): void {
    this.edges.push([from, to]);
  }
  addValidator(v: Validator): void {
    this.validators.push(v);
  }
  setEntry(node: string): void {
    this.entry = node;
  }

  /** Assemble the single graph from all registrations; asserts ownership. */
  build(features: FeatureRegister[] = []): GTMStateGraph {
    for (const f of features) f(this);
    this.assertOwnership();
    const graph = createGTMGraph();
    for (const a of this.agents.values()) graph.addNode(a.id, a.node);
    for (const [from, to] of this.edges) graph.addEdge(from, to);
    for (const v of this.validators) graph.addValidator(v);
    if (this.entry) graph.setEntryPoint(this.entry);
    return graph;
  }

  /** Every gated emittable action must be covered by a registered agent's write permission. */
  assertOwnership(): void {
    for (const a of this.agents.values()) {
      for (const action of a.emittableActions) {
        if (!isGatedAction(action)) continue;
        const family = action.split(".")[1] ?? "";
        const covered = a.permissions.some(
          (p) =>
            p.scope === "write" &&
            (p.gated || family.startsWith(p.tool) || p.tool === family),
        );
        if (!covered) {
          throw new Error(
            `Agent '${a.id}' emits gated '${action}' without a covering write permission`,
          );
        }
      }
    }
  }

  agentFor(action: string): AgentId | null {
    for (const a of this.agents.values()) {
      if (a.emittableActions.includes(action)) return a.id;
    }
    return null;
  }
}
