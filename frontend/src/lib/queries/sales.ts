import { readFile, readdir } from "fs/promises";
import { join } from "path";
import type {
  Prospect,
  RevenueMetrics,
  SprintData,
  SprintScorecard,
  ContentDraft,
  SalesOverview,
} from "@/types/sales";

// ---------------------------------------------------------------------------
// Paths — Sandman workspace and Obsidian vault on the Mac Studio
// ---------------------------------------------------------------------------

const SANDMAN = "/Users/oaisis-admin/sandman-workspace";
const BRAIN = "/Users/oaisis-admin/oaisis-brain";

const OUTBOUND_STATE = join(SANDMAN, "data/outbound_prospecting/outbound_state.json");
const METRICS_FILE = join(SANDMAN, "data/revenue/metrics.json");
const SPRINT_FILE = join(SANDMAN, "data/revenue/90-day-sprint.json");
const CONTENT_DRAFTS_DIR = join(BRAIN, "content/drafts");

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function readJson<T>(path: string): Promise<T | null> {
  try {
    const raw = await readFile(path, "utf-8");
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Prospects / Leads
// ---------------------------------------------------------------------------

export async function getProspects(): Promise<Prospect[]> {
  const data = await readJson<{
    prospects: Record<string, Omit<Prospect, "id">>;
  }>(OUTBOUND_STATE);
  if (!data?.prospects) return [];

  return Object.entries(data.prospects).map(([id, p]) => ({ id, ...p }));
}

// ---------------------------------------------------------------------------
// Revenue Metrics
// ---------------------------------------------------------------------------

export async function getRevenueMetrics(): Promise<RevenueMetrics> {
  const data = await readJson<RevenueMetrics>(METRICS_FILE);
  return (
    data ?? {
      stripe_connected: false,
      mrr: 0,
      arr: 0,
      customer_count: 0,
      founding_slots_remaining: 20,
      founding_slots_filled: 0,
      founding_slots_total: 20,
      wig_target: 10_000_000,
      months_remaining: 9,
    }
  );
}

// ---------------------------------------------------------------------------
// Sprint
// ---------------------------------------------------------------------------

export async function getSprintData(): Promise<{
  sprint: SprintData;
  scorecard: SprintScorecard;
}> {
  const data = await readJson<{
    sprint: {
      name: string;
      start_date: string;
      end_date: string;
      total_days: number;
      phases: SprintData["phases"];
    };
    scorecard: SprintScorecard;
  }>(SPRINT_FILE);

  const startDate = data?.sprint?.start_date
    ? new Date(data.sprint.start_date)
    : new Date();
  const now = new Date();
  const diffMs = now.getTime() - startDate.getTime();
  const currentDay = Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));

  const sprint: SprintData = {
    name: data?.sprint?.name ?? "Revenue Sprint",
    start_date: data?.sprint?.start_date ?? now.toISOString().slice(0, 10),
    end_date: data?.sprint?.end_date ?? "",
    total_days: data?.sprint?.total_days ?? 90,
    current_day: Math.min(currentDay, data?.sprint?.total_days ?? 90),
    phases: data?.sprint?.phases ?? [],
  };

  const scorecard: SprintScorecard = data?.scorecard ?? {
    total_warm_outreach: 0,
    total_cold_outreach: 0,
    total_warm_replies: 0,
    total_cold_replies: 0,
    total_demos_booked: 0,
    total_demos_completed: 0,
    total_closes: 0,
    total_content_posts: 0,
    total_referrals: 0,
    mrr: 0,
    case_studies_published: 0,
  };

  return { sprint, scorecard };
}

// ---------------------------------------------------------------------------
// Content Drafts
// ---------------------------------------------------------------------------

function parseTweetDrafts(raw: string, date: string): ContentDraft[] {
  const drafts: ContentDraft[] = [];

  // Extract header info
  const themeMatch = raw.match(/Theme:\s*(.+?)(?:\s*\|)/);
  const theme = themeMatch?.[1]?.trim() ?? "";

  // Split by horizontal rules to get individual tweets
  const sections = raw.split(/\n---\n/).filter((s) => s.trim());

  for (const section of sections) {
    const headerMatch = section.match(
      /TWEET\s+(\d+)\s*\|\s*Pillar:\s*(.+?)\s*\|\s*Tone:\s*(.+)/
    );
    if (!headerMatch) continue;

    const [, num, pillar, tone] = headerMatch;
    const seedMatch = section.match(/Seed:\s*([\s\S]+?)(?:\n\n|$)/);

    // Extract variants
    const variants: { label: string; text: string }[] = [];
    const variantRegex = /Variant\s+([A-Z]):\s*\n```\n([\s\S]*?)```/g;
    let match;
    while ((match = variantRegex.exec(section)) !== null) {
      variants.push({
        label: `Variant ${match[1]}`,
        text: match[2].trim(),
      });
    }

    if (variants.length > 0) {
      drafts.push({
        id: `tweet-${date}-${num}`,
        platform: "twitter",
        date,
        theme,
        pillar: pillar.trim(),
        tone: tone.trim(),
        seed: seedMatch?.[1]?.trim(),
        variants,
      });
    }
  }

  return drafts;
}

function parseLinkedInDrafts(raw: string, date: string): ContentDraft[] {
  const drafts: ContentDraft[] = [];

  const pillarMatch = raw.match(/Pillar:\s*(.+?)\s*(?:\(|$)/m);
  const toneMatch = raw.match(/Tone:\s*(.+)/m);
  const seedMatch = raw.match(/Seed:\s*([\s\S]+?)(?:\n\n|$)/);

  // Extract hook variants
  const hookA = raw.match(/Hook Variant A:\s*\n([\s\S]+?)(?:\n\n)/)?.[1]?.trim();
  const hookB = raw.match(/Hook Variant B:\s*\n([\s\S]+?)(?:\n\n)/)?.[1]?.trim();

  // Extract full post
  const fullPost = raw
    .match(/Full Post.*?:\s*\n\n([\s\S]+?)$/)?.[1]
    ?.trim();

  const variants: { label: string; text: string }[] = [];
  if (fullPost) {
    variants.push({ label: "Full Post", text: fullPost });
  }
  if (hookA) {
    variants.push({ label: "Hook A", text: hookA });
  }
  if (hookB) {
    variants.push({ label: "Hook B", text: hookB });
  }

  if (variants.length > 0) {
    drafts.push({
      id: `linkedin-${date}-1`,
      platform: "linkedin",
      date,
      theme: "",
      pillar: pillarMatch?.[1]?.trim() ?? "",
      tone: toneMatch?.[1]?.trim() ?? "",
      seed: seedMatch?.[1]?.trim(),
      variants,
    });
  }

  return drafts;
}

export async function getContentDrafts(): Promise<ContentDraft[]> {
  const drafts: ContentDraft[] = [];

  try {
    const dateDirs = await readdir(CONTENT_DRAFTS_DIR);
    // Sort descending — most recent first
    const sorted = dateDirs.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().reverse();

    for (const dateDir of sorted.slice(0, 7)) {
      const dirPath = join(CONTENT_DRAFTS_DIR, dateDir);
      let files: string[];
      try {
        files = await readdir(dirPath);
      } catch {
        continue;
      }

      for (const file of files) {
        if (!file.endsWith(".md")) continue;
        const raw = await readFile(join(dirPath, file), "utf-8");

        if (file.includes("tweets") || file.includes("tweet")) {
          drafts.push(...parseTweetDrafts(raw, dateDir));
        } else if (file.includes("linkedin")) {
          drafts.push(...parseLinkedInDrafts(raw, dateDir));
        }
      }
    }
  } catch {
    // Drafts directory may not exist yet
  }

  return drafts;
}

// ---------------------------------------------------------------------------
// Sales Overview (aggregated)
// ---------------------------------------------------------------------------

export async function getSalesOverview(): Promise<SalesOverview> {
  const [metrics, { sprint, scorecard }, prospects] = await Promise.all([
    getRevenueMetrics(),
    getSprintData(),
    getProspects(),
  ]);

  return {
    metrics,
    sprint,
    scorecard,
    prospect_count: prospects.length,
    emails_drafted: prospects.filter((p) => p.draft_body).length,
    emails_queued: prospects.filter((p) => p.status === "queued").length,
  };
}
