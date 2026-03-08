"use client";

import { useState, useCallback } from "react";
import {
  Copy,
  Check,
  Send,
  Mail,
  Users,
  Target,
  Calendar,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Zap,
  Twitter,
  Linkedin,
  TrendingUp,
  ArrowRight,
} from "lucide-react";
import {
  GlassCard,
  GlassCardHeader,
  GlassCardContent,
} from "@/components/ui/glass-card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type {
  Prospect,
  ContentDraft,
  SalesOverview,
  PipelineStage,
} from "@/types/sales";
import { PIPELINE_STAGES } from "@/types/sales";

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface SalesHubClientProps {
  overview: SalesOverview;
  prospects: Prospect[];
  contentDrafts: ContentDraft[];
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

type TabKey = "content" | "leads" | "emails" | "pipeline";

const TABS: { key: TabKey; label: string; icon: React.ReactNode }[] = [
  { key: "content", label: "Content", icon: <Twitter className="size-4" /> },
  { key: "leads", label: "Leads", icon: <Users className="size-4" /> },
  { key: "emails", label: "Emails", icon: <Mail className="size-4" /> },
  { key: "pipeline", label: "Pipeline", icon: <Target className="size-4" /> },
];

// ---------------------------------------------------------------------------
// Copy button hook
// ---------------------------------------------------------------------------

function useCopy() {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const copy = useCallback(async (text: string, id: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }, []);

  return { copiedId, copy };
}

// ---------------------------------------------------------------------------
// Stat Card
// ---------------------------------------------------------------------------

function StatCard({
  label,
  value,
  subtitle,
  icon,
}: {
  label: string;
  value: string;
  subtitle: string;
  icon: React.ReactNode;
}) {
  return (
    <GlassCard className="p-[25px]">
      <div className="flex items-start justify-between">
        <div className="flex flex-col gap-2">
          <span className="text-[14px] text-text-secondary">{label}</span>
          <span className="text-[30px] font-semibold leading-[36px] tracking-[0.4px] text-text-primary">
            {value}
          </span>
          <span className="text-[12px] text-text-secondary">{subtitle}</span>
        </div>
        <div className="flex size-12 items-center justify-center rounded-[12px] bg-primary-10">
          {icon}
        </div>
      </div>
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// Content Tab
// ---------------------------------------------------------------------------

function ContentTab({ drafts }: { drafts: ContentDraft[] }) {
  const { copiedId, copy } = useCopy();
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const tweets = drafts.filter((d) => d.platform === "twitter");
  const linkedin = drafts.filter((d) => d.platform === "linkedin");

  if (drafts.length === 0) {
    return (
      <GlassCard className="p-8 text-center">
        <Twitter className="mx-auto size-8 text-text-secondary opacity-40" />
        <p className="mt-3 text-[14px] text-text-secondary">
          No content drafts yet. Sandman drafts at 9 PM nightly.
        </p>
      </GlassCard>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Tweets */}
      {tweets.length > 0 && (
        <GlassCard>
          <GlassCardHeader>
            <div className="flex items-center gap-2">
              <Twitter className="size-5 text-sky-500" />
              <h3 className="text-[16px] font-semibold text-text-primary">
                Tweets
              </h3>
              <span className="ml-auto rounded-full bg-sky-50 px-2.5 py-0.5 text-[12px] font-medium text-sky-700">
                {tweets.length}
              </span>
            </div>
          </GlassCardHeader>
          <GlassCardContent>
            <div className="flex flex-col gap-4">
              {tweets.map((tweet) => (
                <div
                  key={tweet.id}
                  className="rounded-xl border border-border-input bg-white/40 p-4"
                >
                  <div className="mb-2 flex items-center gap-2">
                    <span className="rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700">
                      {tweet.pillar}
                    </span>
                    <span className="rounded-md bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                      {tweet.tone}
                    </span>
                    <span className="ml-auto text-[11px] text-text-secondary">
                      {tweet.date}
                    </span>
                  </div>
                  {tweet.seed && (
                    <p className="mb-3 text-[12px] italic text-text-secondary">
                      {tweet.seed}
                    </p>
                  )}
                  <div className="flex flex-col gap-3">
                    {tweet.variants.map((v, i) => (
                      <div
                        key={i}
                        className="group relative rounded-lg border border-slate-100 bg-white/60 p-3"
                      >
                        <div className="mb-1.5 flex items-center justify-between">
                          <span className="text-[11px] font-medium text-text-secondary">
                            {v.label}
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 gap-1.5 px-2 text-[12px] opacity-0 transition-opacity group-hover:opacity-100"
                            onClick={() => copy(v.text, `${tweet.id}-${i}`)}
                          >
                            {copiedId === `${tweet.id}-${i}` ? (
                              <>
                                <Check className="size-3.5 text-emerald-500" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="size-3.5" />
                                Copy
                              </>
                            )}
                          </Button>
                        </div>
                        <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-text-primary">
                          {v.text}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </GlassCardContent>
        </GlassCard>
      )}

      {/* LinkedIn */}
      {linkedin.length > 0 && (
        <GlassCard>
          <GlassCardHeader>
            <div className="flex items-center gap-2">
              <Linkedin className="size-5 text-blue-600" />
              <h3 className="text-[16px] font-semibold text-text-primary">
                LinkedIn
              </h3>
              <span className="ml-auto rounded-full bg-blue-50 px-2.5 py-0.5 text-[12px] font-medium text-blue-700">
                {linkedin.length}
              </span>
            </div>
          </GlassCardHeader>
          <GlassCardContent>
            <div className="flex flex-col gap-4">
              {linkedin.map((post) => (
                <div
                  key={post.id}
                  className="rounded-xl border border-border-input bg-white/40 p-4"
                >
                  <div className="mb-2 flex items-center gap-2">
                    <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                      {post.pillar}
                    </span>
                    <span className="rounded-md bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                      {post.tone}
                    </span>
                    <span className="ml-auto text-[11px] text-text-secondary">
                      {post.date}
                    </span>
                  </div>
                  <div className="flex flex-col gap-3">
                    {post.variants.map((v, i) => {
                      const isExpanded = expandedId === `${post.id}-${i}`;
                      const isLong = v.text.length > 200;
                      return (
                        <div
                          key={i}
                          className="group relative rounded-lg border border-slate-100 bg-white/60 p-3"
                        >
                          <div className="mb-1.5 flex items-center justify-between">
                            <span className="text-[11px] font-medium text-text-secondary">
                              {v.label}
                            </span>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 gap-1.5 px-2 text-[12px] opacity-0 transition-opacity group-hover:opacity-100"
                              onClick={() => copy(v.text, `${post.id}-${i}`)}
                            >
                              {copiedId === `${post.id}-${i}` ? (
                                <>
                                  <Check className="size-3.5 text-emerald-500" />
                                  Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="size-3.5" />
                                  Copy
                                </>
                              )}
                            </Button>
                          </div>
                          <p
                            className={cn(
                              "whitespace-pre-wrap text-[13px] leading-relaxed text-text-primary",
                              !isExpanded && isLong && "line-clamp-6"
                            )}
                          >
                            {v.text}
                          </p>
                          {isLong && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedId(isExpanded ? null : `${post.id}-${i}`)
                              }
                              className="mt-2 flex items-center gap-1 text-[12px] font-medium text-primary hover:underline"
                            >
                              {isExpanded ? (
                                <>
                                  Show less <ChevronUp className="size-3" />
                                </>
                              ) : (
                                <>
                                  Show more <ChevronDown className="size-3" />
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </GlassCardContent>
        </GlassCard>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Leads Tab
// ---------------------------------------------------------------------------

function LeadsTab({ prospects }: { prospects: Prospect[] }) {
  const [sortBy, setSortBy] = useState<"icp_score" | "company" | "status">(
    "icp_score"
  );

  const sorted = [...prospects].sort((a, b) => {
    if (sortBy === "icp_score") return b.icp_score - a.icp_score;
    if (sortBy === "company") return a.company.localeCompare(b.company);
    return a.status.localeCompare(b.status);
  });

  if (prospects.length === 0) {
    return (
      <GlassCard className="p-8 text-center">
        <Users className="mx-auto size-8 text-text-secondary opacity-40" />
        <p className="mt-3 text-[14px] text-text-secondary">
          No leads yet. Outbound prospecting runs nightly at 11 PM.
        </p>
      </GlassCard>
    );
  }

  return (
    <GlassCard>
      <GlassCardHeader>
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[16px] font-semibold text-text-primary">
              All Leads
            </h3>
            <p className="mt-0.5 text-[13px] text-text-secondary">
              {prospects.length} prospects tracked
            </p>
          </div>
          <div className="flex gap-1">
            {(
              [
                { key: "icp_score", label: "ICP Score" },
                { key: "company", label: "Company" },
                { key: "status", label: "Status" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setSortBy(opt.key)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors",
                  sortBy === opt.key
                    ? "bg-primary text-white"
                    : "bg-white/50 text-text-secondary hover:bg-white/70"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </GlassCardHeader>
      <GlassCardContent>
        <div className="flex flex-col gap-3">
          {sorted.map((p) => (
            <LeadCard key={p.id} prospect={p} />
          ))}
        </div>
      </GlassCardContent>
    </GlassCard>
  );
}

function LeadCard({ prospect: p }: { prospect: Prospect }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="rounded-xl border border-border-input bg-white/40 p-4 transition-shadow hover:shadow-sm">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <h4 className="text-[14px] font-semibold text-text-primary">
              {p.contact}
            </h4>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-medium",
                p.icp_score >= 8
                  ? "bg-emerald-50 text-emerald-700"
                  : p.icp_score >= 6
                    ? "bg-amber-50 text-amber-700"
                    : "bg-slate-50 text-slate-600"
              )}
            >
              ICP {p.icp_score}
            </span>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-medium",
                PIPELINE_STAGES.find((s) => s.key === p.status)?.color ??
                  "bg-slate-100 text-slate-700"
              )}
            >
              {PIPELINE_STAGES.find((s) => s.key === p.status)?.label ??
                p.status}
            </span>
          </div>
          <p className="mt-0.5 text-[13px] text-text-secondary">
            {p.title} @ {p.company}
          </p>
          <p className="mt-0.5 text-[12px] text-text-secondary">{p.size}</p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "rounded-md px-2 py-0.5 text-[11px] font-medium uppercase",
              p.track === "ii"
                ? "bg-indigo-50 text-indigo-700"
                : "bg-violet-50 text-violet-700"
            )}
          >
            {p.track === "ii" ? "II" : "CIS/AIOS"}
          </span>
          {p.source_url && (
            <a
              href={p.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex size-7 items-center justify-center rounded-lg text-text-secondary hover:bg-white/60"
            >
              <ExternalLink className="size-3.5" />
            </a>
          )}
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            className="flex size-7 items-center justify-center rounded-lg text-text-secondary hover:bg-white/60"
          >
            {expanded ? (
              <ChevronUp className="size-4" />
            ) : (
              <ChevronDown className="size-4" />
            )}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="mt-3 border-t border-slate-100 pt-3">
          <p className="mb-2 text-[12px] font-medium text-text-secondary">
            Pain Signals
          </p>
          <ul className="mb-3 flex flex-col gap-1">
            {p.pain_signals.map((s, i) => (
              <li
                key={i}
                className="text-[12px] leading-relaxed text-text-primary before:mr-1.5 before:content-['•']"
              >
                {s}
              </li>
            ))}
          </ul>
          <p className="mb-1 text-[12px] font-medium text-text-secondary">
            Outreach Angle
          </p>
          <p className="text-[12px] leading-relaxed text-text-primary">
            {p.outreach_angle}
          </p>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Emails Tab
// ---------------------------------------------------------------------------

function EmailsTab({ prospects }: { prospects: Prospect[] }) {
  const { copiedId, copy } = useCopy();
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const emails = prospects.filter((p) => p.draft_body);

  async function updateStatus(id: string, status: string) {
    setUpdatingId(id);
    try {
      await fetch(`/api/sales/leads/${id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      // Trigger a soft refresh
      window.location.reload();
    } catch {
      // Silently fail for now
    } finally {
      setUpdatingId(null);
    }
  }

  if (emails.length === 0) {
    return (
      <GlassCard className="p-8 text-center">
        <Mail className="mx-auto size-8 text-text-secondary opacity-40" />
        <p className="mt-3 text-[14px] text-text-secondary">
          No email drafts yet. Outbound prospecting generates these nightly.
        </p>
      </GlassCard>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {emails.map((p) => (
        <GlassCard key={p.id}>
          <GlassCardHeader>
            <div className="flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-[14px] font-semibold text-text-primary">
                    To: {p.contact}
                  </h3>
                  <span className="text-[12px] text-text-secondary">
                    ({p.title} @ {p.company})
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[11px] font-medium",
                      PIPELINE_STAGES.find((s) => s.key === p.status)?.color ??
                        "bg-slate-100 text-slate-700"
                    )}
                  >
                    {PIPELINE_STAGES.find((s) => s.key === p.status)?.label ??
                      p.status}
                  </span>
                </div>
                <p className="mt-0.5 text-[13px] font-medium text-text-primary">
                  Subject: {p.draft_subject}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 gap-1.5 text-[12px]"
                  onClick={() =>
                    copy(
                      `Subject: ${p.draft_subject}\n\n${p.draft_body}`,
                      `email-${p.id}`
                    )
                  }
                >
                  {copiedId === `email-${p.id}` ? (
                    <>
                      <Check className="size-3.5 text-emerald-500" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" />
                      Copy All
                    </>
                  )}
                </Button>
                {p.status === "queued" && (
                  <Button
                    size="sm"
                    className="h-8 gap-1.5 text-[12px]"
                    disabled={updatingId === p.id}
                    onClick={() => updateStatus(p.id, "approved")}
                  >
                    <Check className="size-3.5" />
                    Approve
                  </Button>
                )}
                {p.status === "approved" && (
                  <Button
                    size="sm"
                    className="h-8 gap-1.5 text-[12px]"
                    disabled={updatingId === p.id}
                    onClick={() => updateStatus(p.id, "sent")}
                  >
                    <Send className="size-3.5" />
                    Mark Sent
                  </Button>
                )}
              </div>
            </div>
          </GlassCardHeader>
          <GlassCardContent>
            <div className="rounded-lg border border-slate-100 bg-white/60 p-4">
              <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-text-primary">
                {p.draft_body}
              </p>
            </div>
            {p.drafted_at && (
              <p className="mt-2 text-[11px] text-text-secondary">
                Drafted{" "}
                {new Date(p.drafted_at).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </p>
            )}
          </GlassCardContent>
        </GlassCard>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pipeline Tab (Kanban)
// ---------------------------------------------------------------------------

function PipelineTab({ prospects }: { prospects: Prospect[] }) {
  // Group prospects by status
  const grouped = PIPELINE_STAGES.map((stage) => ({
    ...stage,
    prospects: prospects.filter((p) => p.status === stage.key),
  }));

  // Only show stages that have prospects or are key stages
  const visibleStages = grouped.filter(
    (g) =>
      g.prospects.length > 0 ||
      ["researched", "drafted", "queued", "sent", "replied", "meeting_booked"].includes(
        g.key
      )
  );

  return (
    <div className="overflow-x-auto pb-4">
      <div className="flex gap-4" style={{ minWidth: visibleStages.length * 260 }}>
        {visibleStages.map((stage) => (
          <div
            key={stage.key}
            className="flex w-[250px] shrink-0 flex-col rounded-xl border border-border-input bg-white/30 p-3"
          >
            <div className="mb-3 flex items-center justify-between">
              <span
                className={cn(
                  "rounded-lg px-2.5 py-1 text-[12px] font-semibold",
                  stage.color
                )}
              >
                {stage.label}
              </span>
              <span className="rounded-full bg-white/60 px-2 py-0.5 text-[11px] font-medium text-text-secondary">
                {stage.prospects.length}
              </span>
            </div>
            <div className="flex flex-col gap-2">
              {stage.prospects.map((p) => (
                <div
                  key={p.id}
                  className="rounded-lg border border-white/40 bg-white/60 p-3 shadow-sm transition-shadow hover:shadow-md"
                >
                  <p className="text-[13px] font-medium text-text-primary">
                    {p.contact}
                  </p>
                  <p className="text-[11px] text-text-secondary">{p.company}</p>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[10px] font-medium",
                        p.icp_score >= 8
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-amber-50 text-amber-700"
                      )}
                    >
                      ICP {p.icp_score}
                    </span>
                    <span className="rounded bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium uppercase text-slate-600">
                      {p.track === "ii" ? "II" : "CIS"}
                    </span>
                  </div>
                </div>
              ))}
              {stage.prospects.length === 0 && (
                <p className="py-6 text-center text-[12px] text-text-secondary opacity-50">
                  Empty
                </p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Quick Actions
// ---------------------------------------------------------------------------

function QuickActions({
  overview,
}: {
  overview: SalesOverview;
}) {
  const sprintProgress = Math.round(
    (overview.sprint.current_day / overview.sprint.total_days) * 100
  );
  const currentPhase =
    overview.sprint.phases.find(
      (p) =>
        overview.sprint.current_day >= p.start_day &&
        overview.sprint.current_day <= p.end_day
    ) ?? overview.sprint.phases[0];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {/* Sprint Progress */}
      <GlassCard className="p-[25px]">
        <h3 className="text-[16px] font-semibold text-text-primary">
          90-Day Sprint
        </h3>
        <p className="mt-0.5 text-[13px] text-text-secondary">
          {overview.sprint.name}
        </p>
        <div className="mt-4">
          <div className="flex items-center justify-between text-[12px]">
            <span className="font-medium text-text-primary">
              Day {overview.sprint.current_day} of {overview.sprint.total_days}
            </span>
            <span className="text-text-secondary">{sprintProgress}%</span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${sprintProgress}%` }}
            />
          </div>
          {currentPhase && (
            <div className="mt-3 rounded-lg bg-primary-05 p-3">
              <p className="text-[12px] font-medium text-primary">
                Phase {currentPhase.number}: {currentPhase.name}
              </p>
              <p className="mt-0.5 text-[11px] text-text-secondary">
                Gate: {currentPhase.gate}
              </p>
            </div>
          )}
        </div>
      </GlassCard>

      {/* Scorecard */}
      <GlassCard className="p-[25px]">
        <h3 className="text-[16px] font-semibold text-text-primary">
          Scorecard
        </h3>
        <p className="mt-0.5 text-[13px] text-text-secondary">
          Sprint performance to date
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3">
          {[
            {
              label: "Warm Outreach",
              value: overview.scorecard.total_warm_outreach,
            },
            {
              label: "Cold Outreach",
              value: overview.scorecard.total_cold_outreach,
            },
            { label: "Demos Booked", value: overview.scorecard.total_demos_booked },
            { label: "Closes", value: overview.scorecard.total_closes },
            {
              label: "Content Posts",
              value: overview.scorecard.total_content_posts,
            },
            {
              label: "MRR",
              value: `$${overview.scorecard.mrr.toLocaleString()}`,
            },
          ].map((item) => (
            <div key={item.label} className="rounded-lg bg-white/40 p-2.5">
              <p className="text-[11px] text-text-secondary">{item.label}</p>
              <p className="text-[18px] font-semibold text-text-primary">
                {item.value}
              </p>
            </div>
          ))}
        </div>
      </GlassCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Client Component
// ---------------------------------------------------------------------------

export function SalesHubClient({
  overview,
  prospects,
  contentDrafts,
}: SalesHubClientProps) {
  const [activeTab, setActiveTab] = useState<TabKey>("content");

  return (
    <div className="flex flex-col gap-6">
      {/* Stats Row */}
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Leads"
          value={overview.prospect_count.toString()}
          subtitle="Researched prospects"
          icon={<Users className="size-6 text-primary" />}
        />
        <StatCard
          label="Emails Drafted"
          value={overview.emails_drafted.toString()}
          subtitle={`${overview.emails_queued} in queue`}
          icon={<Mail className="size-6 text-primary" />}
        />
        <StatCard
          label="Sprint Day"
          value={overview.sprint.current_day.toString()}
          subtitle={`of ${overview.sprint.total_days} — ${overview.sprint.phases.find((p) => overview.sprint.current_day >= p.start_day && overview.sprint.current_day <= p.end_day)?.name ?? "Sprint"}`}
          icon={<Calendar className="size-6 text-primary" />}
        />
        <StatCard
          label="MRR"
          value={`$${overview.metrics.mrr.toLocaleString()}`}
          subtitle={`${overview.metrics.founding_slots_remaining} founding slots left`}
          icon={<TrendingUp className="size-6 text-primary" />}
        />
      </div>

      {/* Tab Bar */}
      <div className="flex items-center gap-1 rounded-xl border border-border-input bg-white/40 p-1">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={cn(
              "flex items-center gap-2 rounded-lg px-4 py-2.5 text-[13px] font-medium transition-all",
              activeTab === tab.key
                ? "bg-primary text-white shadow-sm"
                : "text-text-secondary hover:bg-white/60 hover:text-text-primary"
            )}
          >
            {tab.icon}
            {tab.label}
            {tab.key === "emails" && overview.emails_queued > 0 && (
              <span
                className={cn(
                  "ml-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                  activeTab === tab.key
                    ? "bg-white/20 text-white"
                    : "bg-amber-100 text-amber-700"
                )}
              >
                {overview.emails_queued}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === "content" && <ContentTab drafts={contentDrafts} />}
      {activeTab === "leads" && <LeadsTab prospects={prospects} />}
      {activeTab === "emails" && <EmailsTab prospects={prospects} />}
      {activeTab === "pipeline" && <PipelineTab prospects={prospects} />}

      {/* Quick Actions / Sprint */}
      <QuickActions overview={overview} />
    </div>
  );
}
