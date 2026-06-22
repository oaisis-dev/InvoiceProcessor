/**
 * Agent identity & tool-permission model (Shared Contract §2.3).
 *
 * The ten agent ids are FIXED here. GTM007 ships no live nodes — only this
 * permission vocabulary and the `AgentNode` shape that GTM008+ feature lanes
 * register against. Every gated action an agent emits must be backed by a
 * covering `write` permission (enforced by the registry).
 */
import type { GTMState } from "../state/gtm-state.js";
import type { NodeFn } from "../orchestrator/graph.js";

export const AGENT_IDS = [
  "icp_research",
  "account_enrichment",
  "lead_discovery",
  "outreach_strategy",
  "outbound_execution",
  "meeting_booking",
  "project_scoping",
  "customer_followup",
  "gtm_orchestrator",
  "compliance_approval",
] as const;
export type AgentId = (typeof AGENT_IDS)[number];

export const MCP_SERVERS = [
  "slack",
  "gmail",
  "salesforce",
  "calendar",
  "pandadoc",
  "web",
] as const;
export type McpServer = (typeof MCP_SERVERS)[number];

export const TOOL_SCOPES = ["read", "write"] as const;
export type ToolScope = (typeof TOOL_SCOPES)[number];

export interface ToolPermission {
  server: McpServer;
  /** Tool/verb family this permission grants, e.g. `send_email`, `send`. */
  tool: string;
  scope: ToolScope;
  /** True when invoking this tool requires a HITL approval. */
  gated: boolean;
}

export interface AgentNode {
  id: AgentId;
  description: string;
  node: NodeFn;
  permissions: ToolPermission[];
  /** Dotted verbs this agent may emit as diff `action`s. */
  emittableActions: string[];
}

export function isAgentId(x: string): x is AgentId {
  return (AGENT_IDS as readonly string[]).includes(x);
}

// `GTMState` is re-exported as a type for convenience of agent authors.
export type { GTMState };
