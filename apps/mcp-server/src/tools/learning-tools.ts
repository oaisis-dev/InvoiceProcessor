/** Learning tools -- self-learning entry management and compaction. */

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  LearningEntryRepository,
  LearningCompactedRepository,
  type SupabaseClientManager,
} from "@invoiceprocessor/shared";
import { jsonResponse } from "./_helpers.js";

export function registerLearningTools(
  server: McpServer,
  db: SupabaseClientManager,
): void {
  const entryRepo = new LearningEntryRepository(db);
  const compactedRepo = new LearningCompactedRepository(db);

  server.tool(
    "save_learning",
    "Save a new learning entry (correction or override). Type must be one of: category_correction, extraction_correction, vendor_mapping, validation_override, general. Source must be one of: user, system, import.",
    {
      org_id: z.string(),
      type: z.string(),
      subject: z.string().nullish(),
      original: z.string().nullish(),
      corrected: z.string().nullish(),
      context: z.record(z.unknown()).nullish(),
      source: z.string().default("user"),
    },
    async ({ org_id, type, subject, original, corrected, context, source }) => {
      const entry = await entryRepo.insert(
        org_id,
        type,
        subject ?? undefined,
        original ?? undefined,
        corrected ?? undefined,
        context as Record<string, unknown> | undefined,
        source,
      );
      return jsonResponse({ status: "ok", id: entry.id, org_id });
    },
  );

  server.tool(
    "get_org_learnings",
    "Get compacted learnings for an org plus a needs_compaction flag. Returns {prompt_text, rules, entry_hash, needs_compaction}. The agent should re-compact when needs_compaction is true.",
    { org_id: z.string() },
    async ({ org_id }) => {
      const [compacted, activeEntries] = await Promise.all([
        compactedRepo.get(org_id),
        entryRepo.listActive(org_id),
      ]);
      const currentHash = LearningEntryRepository.computeEntryHash(activeEntries);

      if (compacted === null) {
        return jsonResponse({
          prompt_text: "",
          rules: [],
          entry_hash: "",
          entry_count: activeEntries.length,
          needs_compaction: activeEntries.length > 0,
        });
      }

      return jsonResponse({
        prompt_text: compacted.prompt_text,
        rules: compacted.rules,
        entry_hash: compacted.entry_hash,
        entry_count: compacted.entry_count,
        needs_compaction: currentHash !== compacted.entry_hash,
      });
    },
  );

  server.tool(
    "list_active_learnings",
    "List all active learning entries for an org (used during compaction). Returns full entry details ordered by created_at ascending.",
    { org_id: z.string() },
    async ({ org_id }) => {
      const entries = await entryRepo.listActive(org_id);
      return jsonResponse(entries);
    },
  );

  server.tool(
    "save_compacted_learnings",
    "Save LLM-compacted learnings for an org (upsert on org_id).",
    {
      org_id: z.string(),
      prompt_text: z.string(),
      rules: z.array(z.record(z.unknown())),
      entry_hash: z.string(),
      entry_count: z.number(),
    },
    async ({ org_id, prompt_text, rules, entry_hash, entry_count }) => {
      await compactedRepo.upsert(org_id, prompt_text, rules, entry_hash, entry_count);
      return jsonResponse({ status: "ok", org_id });
    },
  );

  server.tool(
    "list_learnings",
    "List learning entries for an org (for UI management). Optionally filter by type. Returns most recent first.",
    {
      org_id: z.string(),
      type: z.string().nullish(),
      limit: z.number().default(100),
    },
    async ({ org_id, type, limit }) => {
      const entries = await entryRepo.listEntries(org_id, type ?? undefined, limit);
      return jsonResponse(entries);
    },
  );

  server.tool(
    "deactivate_learning",
    "Soft-delete a learning entry by setting is_active=false.",
    { learning_id: z.string() },
    async ({ learning_id }) => {
      await entryRepo.deactivate(learning_id);
      return jsonResponse({ status: "ok", learning_id });
    },
  );
}
