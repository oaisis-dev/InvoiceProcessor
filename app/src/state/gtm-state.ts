/**
 * GTM Agent — canonical working-memory state (Shared Contract §1).
 *
 * This is the ONE source of truth for the shape that flows through the
 * orchestrator graph. Every downstream GTM feature (GTM008–018) imports these
 * `*Schema` values and inferred `type`s and is FORBIDDEN from redefining them.
 * Widen here; never fork.
 *
 * The top-level `GTMStateSchema` has exactly 10 keys — adding an 11th is a
 * contract change that must be agreed across the series.
 */
import { z } from "zod";

/** ISO-8601 timestamp (UTC, e.g. `2026-06-22T16:00:00.000Z`). */
export const IsoDateTimeSchema = z.string();
export type IsoDateTime = z.infer<typeof IsoDateTimeSchema>;

export const RiskLevelSchema = z.enum(["low", "medium", "high", "critical"]);
export type RiskLevel = z.infer<typeof RiskLevelSchema>;

/* ── company ────────────────────────────────────────────────────────────── */

export const CompanyProfileSchema = z.object({
  id: z.string(),
  name: z.string(),
  domain: z.string().optional(),
  industry: z.string().optional(),
  employeeCount: z.number().int().nonnegative().optional(),
  revenuePerEmployeeUsd: z.number().nonnegative().optional(),
  costPerEmployeeUsd: z.number().nonnegative().optional(),
  hqLocation: z.string().optional(),
  segment: z.string().optional(),
  source: z.string().optional(),
  enrichedAt: IsoDateTimeSchema.optional(),
});
export type CompanyProfile = z.infer<typeof CompanyProfileSchema>;

/* ── icpFit ─────────────────────────────────────────────────────────────── */

export const ICPFitScoreSchema = z.object({
  score: z.number().min(0).max(1),
  fit: z.enum(["strong", "moderate", "weak", "none"]).default("none"),
  confidence: z.number().min(0).max(1).default(0),
  rationale: z.string().optional(),
});
export type ICPFitScore = z.infer<typeof ICPFitScoreSchema>;

/* ── contacts ───────────────────────────────────────────────────────────── */

export const ContactSchema = z.object({
  id: z.string(),
  name: z.string(),
  title: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  stakeholderType: z
    .enum(["economic", "champion", "technical", "user", "blocker", "unknown"])
    .default("unknown"),
  linkedinUrl: z.string().optional(),
  optedOut: z.boolean().default(false),
});
export type Contact = z.infer<typeof ContactSchema>;

/* ── signals ────────────────────────────────────────────────────────────── */

export const SignalSchema = z.object({
  id: z.string(),
  kind: z.string(),
  summary: z.string(),
  sourceUrl: z.string().optional(),
  confidence: z.number().min(0).max(1).default(0.5),
  observedAt: IsoDateTimeSchema.optional(),
});
export type Signal = z.infer<typeof SignalSchema>;

/* ── outreachPlan ───────────────────────────────────────────────────────── */

export const OutreachChannelSchema = z.enum([
  "email",
  "linkedin",
  "call",
  "slack",
]);
export type OutreachChannel = z.infer<typeof OutreachChannelSchema>;

export const OutreachStepSchema = z.object({
  order: z.number().int().nonnegative(),
  channel: OutreachChannelSchema,
  action: z.string(),
  touch: z.number().int().positive().default(1),
  sent: z.boolean().default(false),
  scheduledAt: IsoDateTimeSchema.optional(),
});
export type OutreachStep = z.infer<typeof OutreachStepSchema>;

export const OutreachPlanSchema = z.object({
  status: z
    .enum(["draft", "active", "paused", "completed", "exhausted"])
    .default("draft"),
  steps: z.array(OutreachStepSchema).default([]),
  claimsGrounded: z.boolean().default(false),
  qualityGatePassed: z.boolean().default(false),
});
export type OutreachPlan = z.infer<typeof OutreachPlanSchema>;

/* ── emailThread ────────────────────────────────────────────────────────── */

export const EmailThreadSchema = z.object({
  threadId: z.string(),
  lastMessageAt: IsoDateTimeSchema.optional(),
  intent: z
    .enum(["unknown", "interested", "objection", "not_now", "referral", "unsubscribe"])
    .default("unknown"),
  objectionType: z.string().optional(),
});
export type EmailThread = z.infer<typeof EmailThreadSchema>;

/* ── calendarStatus ─────────────────────────────────────────────────────── */

export const CalendarStatusSchema = z.object({
  status: z
    .enum(["none", "proposed", "booked", "routed", "cancelled", "no_show"])
    .default("none"),
  eventId: z.string().optional(),
  meetingLink: z.string().optional(),
  routedToAe: z.boolean().default(false),
  noShow: z.boolean().default(false),
});
export type CalendarStatus = z.infer<typeof CalendarStatusSchema>;

/* ── projectScope ───────────────────────────────────────────────────────── */

export const PricingModelSchema = z.object({
  model: z.enum(["fixed", "retainer", "usage", "milestone"]),
  amountUsd: z.number().nonnegative().optional(),
  notes: z.string().optional(),
});
export type PricingModel = z.infer<typeof PricingModelSchema>;

export const ProjectScopeSchema = z.object({
  whyNow: z.string().optional(),
  pain: z.string().optional(),
  goals: z.array(z.string()).default([]),
  triedAi: z.boolean().default(false),
  topBottlenecks: z.array(z.string()).default([]),
  readiness: z.enum(["unknown", "low", "medium", "high"]).default("unknown"),
  auditPhase: z
    .enum(["none", "scheduled", "in_progress", "delivered"])
    .default("none"),
  pricingModel: PricingModelSchema.optional(),
  proposalStatus: z
    .enum(["none", "drafted", "sent", "signed", "lost"])
    .default("none"),
});
export type ProjectScope = z.infer<typeof ProjectScopeSchema>;

/* ── nextAction ─────────────────────────────────────────────────────────── */

export const NextActionSchema = z.object({
  agentId: z.string(),
  action: z.string(),
  rationale: z.string().optional(),
});
export type NextAction = z.infer<typeof NextActionSchema>;

/* ── canonical state (10 keys, FIXED) ───────────────────────────────────── */

export const GTMStateSchema = z.object({
  company: CompanyProfileSchema,
  icpFit: ICPFitScoreSchema.nullable().default(null),
  contacts: z.array(ContactSchema).default([]),
  signals: z.array(SignalSchema).default([]),
  outreachPlan: OutreachPlanSchema.nullable().default(null),
  emailThread: EmailThreadSchema.nullable().default(null),
  calendarStatus: CalendarStatusSchema.default({}),
  projectScope: ProjectScopeSchema.nullable().default(null),
  nextAction: NextActionSchema.nullable().default(null),
  approvalRequired: z.boolean().default(false),
});
export type GTMState = z.infer<typeof GTMStateSchema>;
