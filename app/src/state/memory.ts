/**
 * Memory tiers (Shared Contract §4). Four tiers, narrowing in lifetime:
 *   short      = model context window (ephemeral; not modelled here)
 *   working    = `GTMState`, graph-passed (this package)
 *   task       = persistent per company.id (postgres)
 *   long_term  = graphDB relationships + vectorDB semantic recall
 *
 * GTM007 ships the PORTS plus in-memory fakes; durable adapters land in the mem
 * lane. Keeping the interfaces here lets every feature target the same seam.
 */
import type { GTMState } from "./gtm-state.js";

export const MEMORY_TIERS = ["short", "working", "task", "long_term"] as const;
export type MemoryTier = (typeof MEMORY_TIERS)[number];

/** task tier: persistent per account/task (postgres, keyed by company.id). */
export interface TaskMemoryPort {
  load(companyId: string): Promise<GTMState | null>;
  save(companyId: string, state: GTMState): Promise<void>;
}

export interface GraphEdge {
  from: string;
  to: string;
  relation: string;
}

export interface SemanticHit {
  id: string;
  text: string;
  score: number;
}

/** long-term tier: graphDB relationships + vectorDB semantic recall. */
export interface LongTermMemoryPort {
  relate(edge: GraphEdge): Promise<void>;
  neighbors(nodeId: string, relation?: string): Promise<string[]>;
  recall(query: string, k: number): Promise<SemanticHit[]>;
}

export class InMemoryTaskMemory implements TaskMemoryPort {
  private store = new Map<string, GTMState>();
  async load(companyId: string): Promise<GTMState | null> {
    return this.store.get(companyId) ?? null;
  }
  async save(companyId: string, state: GTMState): Promise<void> {
    this.store.set(companyId, state);
  }
}

export class InMemoryLongTermMemory implements LongTermMemoryPort {
  private edges: GraphEdge[] = [];
  async relate(edge: GraphEdge): Promise<void> {
    this.edges.push(edge);
  }
  async neighbors(nodeId: string, relation?: string): Promise<string[]> {
    return this.edges
      .filter((e) => e.from === nodeId && (!relation || e.relation === relation))
      .map((e) => e.to);
  }
  async recall(_query: string, _k: number): Promise<SemanticHit[]> {
    return [];
  }
}
