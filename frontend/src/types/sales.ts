// ---------------------------------------------------------------------------
// Sales Hub — Type definitions
// ---------------------------------------------------------------------------

export interface Prospect {
  id: string;
  company: string;
  industry: string;
  size: string;
  contact: string;
  title: string;
  track: "ii" | "cis_aios";
  icp_score: number;
  pain_signals: string[];
  outreach_angle: string;
  source_url: string;
  status: string;
  researched_at: string;
  draft_subject?: string;
  draft_body?: string;
  drafted_at?: string;
  queued_at?: string;
}

export interface RevenueMetrics {
  stripe_connected: boolean;
  mrr: number;
  arr: number;
  customer_count: number;
  founding_slots_remaining: number;
  founding_slots_filled: number;
  founding_slots_total: number;
  wig_target: number;
  months_remaining: number;
}

export interface SprintData {
  name: string;
  start_date: string;
  end_date: string;
  total_days: number;
  current_day: number;
  phases: {
    number: number;
    name: string;
    start_day: number;
    end_day: number;
    gate: string;
    gate_met: boolean;
  }[];
}

export interface SprintScorecard {
  total_warm_outreach: number;
  total_cold_outreach: number;
  total_warm_replies: number;
  total_cold_replies: number;
  total_demos_booked: number;
  total_demos_completed: number;
  total_closes: number;
  total_content_posts: number;
  total_referrals: number;
  mrr: number;
  case_studies_published: number;
}

export interface ContentDraft {
  id: string;
  platform: "twitter" | "linkedin";
  date: string;
  theme: string;
  pillar: string;
  tone: string;
  seed?: string;
  variants: { label: string; text: string }[];
}

export interface SalesOverview {
  metrics: RevenueMetrics;
  sprint: SprintData;
  scorecard: SprintScorecard;
  prospect_count: number;
  emails_drafted: number;
  emails_queued: number;
}

export type PipelineStage =
  | "researched"
  | "drafted"
  | "queued"
  | "approved"
  | "sent"
  | "replied"
  | "meeting_booked"
  | "closed_won"
  | "closed_lost";

export const PIPELINE_STAGES: { key: PipelineStage; label: string; color: string }[] = [
  { key: "researched", label: "Researched", color: "bg-slate-100 text-slate-700" },
  { key: "drafted", label: "Drafted", color: "bg-blue-100 text-blue-700" },
  { key: "queued", label: "In Queue", color: "bg-amber-100 text-amber-700" },
  { key: "approved", label: "Approved", color: "bg-emerald-100 text-emerald-700" },
  { key: "sent", label: "Sent", color: "bg-indigo-100 text-indigo-700" },
  { key: "replied", label: "Replied", color: "bg-purple-100 text-purple-700" },
  { key: "meeting_booked", label: "Meeting", color: "bg-pink-100 text-pink-700" },
  { key: "closed_won", label: "Won", color: "bg-green-100 text-green-800" },
  { key: "closed_lost", label: "Lost", color: "bg-red-100 text-red-700" },
];
