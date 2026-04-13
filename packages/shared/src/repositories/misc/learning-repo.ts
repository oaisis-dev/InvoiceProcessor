import type { SupabaseClientManager } from "../../db.js";
import type { CompactedLearning, LearningEntry } from "../../models.js";

const ENTRIES_TABLE = "agent_learning_entries";
const COMPACTED_TABLE = "agent_learning_compacted";

export class LearningEntryRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async insert(
    orgId: string,
    type: string,
    subject?: string | null,
    original?: string | null,
    corrected?: string | null,
    context?: Record<string, unknown> | null,
    source: string = "user",
  ): Promise<LearningEntry> {
    const row = {
      org_id: orgId,
      type,
      subject: subject ?? null,
      original: original ?? null,
      corrected: corrected ?? null,
      context: context ?? {},
      source,
      is_active: true,
    };
    const { data, error } = await this.db.client
      .from(ENTRIES_TABLE)
      .insert(row)
      .select();
    if (error) throw error;
    return toEntry((data as Record<string, unknown>[])[0]!);
  }

  async listActive(orgId: string): Promise<LearningEntry[]> {
    const { data, error } = await this.db.client
      .from(ENTRIES_TABLE)
      .select("*")
      .eq("org_id", orgId)
      .eq("is_active", true)
      .order("created_at");
    if (error) throw error;
    return (data ?? []).map(toEntry);
  }

  async listEntries(
    orgId: string,
    type?: string | null,
    limit: number = 100,
  ): Promise<LearningEntry[]> {
    let query = this.db.client
      .from(ENTRIES_TABLE)
      .select("*")
      .eq("org_id", orgId);
    if (type) {
      query = query.eq("type", type);
    }
    query = query.order("created_at", { ascending: false }).limit(limit);
    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []).map(toEntry);
  }

  async deactivate(learningId: string): Promise<void> {
    const { error } = await this.db.client
      .from(ENTRIES_TABLE)
      .update({ is_active: false, updated_at: "now()" })
      .eq("id", learningId);
    if (error) throw error;
  }

  static computeEntryHash(entries: LearningEntry[]): string {
    const idsStr = entries
      .map((e) => e.id)
      .sort()
      .join(",");
    // Use Web Crypto API for MD5-like hash (we use a simple hash here)
    // In Bun, we can use Bun.hash or crypto
    const encoder = new TextEncoder();
    const data = encoder.encode(idsStr);
    // Use a simple hash since MD5 is not in Web Crypto; Bun has Bun.CryptoHasher
    let hash = 0;
    for (const byte of data) {
      hash = ((hash << 5) - hash + byte) | 0;
    }
    return Math.abs(hash).toString(16).padStart(8, "0");
  }
}

export class LearningCompactedRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async get(orgId: string): Promise<CompactedLearning | null> {
    const { data, error } = await this.db.client
      .from(COMPACTED_TABLE)
      .select("*")
      .eq("org_id", orgId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toCompacted(data as Record<string, unknown>);
  }

  async upsert(
    orgId: string,
    promptText: string,
    rules: Record<string, unknown>[],
    entryHash: string,
    entryCount: number,
  ): Promise<void> {
    const { error } = await this.db.client
      .from(COMPACTED_TABLE)
      .upsert(
        {
          org_id: orgId,
          prompt_text: promptText,
          rules,
          entry_hash: entryHash,
          entry_count: entryCount,
          updated_at: "now()",
        },
        { onConflict: "org_id" },
      );
    if (error) throw error;
  }
}

function toEntry(row: Record<string, unknown>): LearningEntry {
  return {
    id: row.id as string,
    org_id: row.org_id as string,
    type: row.type as string,
    subject: (row.subject as string) ?? null,
    original: (row.original as string) ?? null,
    corrected: (row.corrected as string) ?? null,
    context: (row.context as Record<string, unknown>) ?? {},
    source: (row.source as string) ?? "user",
    is_active: (row.is_active as boolean) ?? true,
    created_at: (row.created_at as string) ?? null,
    updated_at: (row.updated_at as string) ?? null,
  };
}

function toCompacted(row: Record<string, unknown>): CompactedLearning {
  return {
    org_id: row.org_id as string,
    prompt_text: (row.prompt_text as string) ?? "",
    rules: (row.rules as Record<string, unknown>[]) ?? [],
    entry_hash: (row.entry_hash as string) ?? "",
    entry_count: (row.entry_count as number) ?? 0,
    updated_at: (row.updated_at as string) ?? null,
  };
}
