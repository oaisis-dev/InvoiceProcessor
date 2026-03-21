-- Migration 0016: Agent self-learning tables.
-- append-only correction log + LLM-compacted summaries per org.
BEGIN;

-- Raw correction entries — one row per correction made by user/system
CREATE TABLE IF NOT EXISTS agent_learning_entries (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id      text NOT NULL,
    type        text NOT NULL CHECK (type IN (
                    'category_correction', 'extraction_correction',
                    'vendor_mapping', 'validation_override', 'general'
                )),
    subject     text,              -- e.g. vendor name, field name
    original    text,              -- what the system produced
    corrected   text,              -- what the user corrected to
    context     jsonb DEFAULT '{}', -- additional context (invoice_id, line_item_id, etc.)
    source      text NOT NULL DEFAULT 'user' CHECK (source IN ('user', 'system', 'import')),
    is_active   boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_learning_entries_org_active
    ON agent_learning_entries (org_id, is_active)
    WHERE is_active = true;

CREATE INDEX idx_learning_entries_org_type
    ON agent_learning_entries (org_id, type)
    WHERE is_active = true;

-- LLM-compacted summaries — one row per org (upsert on org_id)
CREATE TABLE IF NOT EXISTS agent_learning_compacted (
    org_id       text PRIMARY KEY,
    prompt_text  text NOT NULL DEFAULT '',   -- LLM-synthesized rules for agent instructions
    rules        jsonb DEFAULT '[]',         -- structured rules array
    entry_hash   text NOT NULL DEFAULT '',   -- md5 of active entry IDs for change detection
    entry_count  int NOT NULL DEFAULT 0,     -- number of entries included in compaction
    updated_at   timestamptz NOT NULL DEFAULT now()
);

-- RLS policies (service_role bypasses RLS, but define for completeness)
ALTER TABLE agent_learning_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_learning_compacted ENABLE ROW LEVEL SECURITY;

-- Service role has full access
CREATE POLICY "service_role_full_access_learning_entries"
    ON agent_learning_entries FOR ALL
    USING (auth.role() = 'service_role');

CREATE POLICY "service_role_full_access_learning_compacted"
    ON agent_learning_compacted FOR ALL
    USING (auth.role() = 'service_role');

-- Authenticated users can read their org's data
CREATE POLICY "authenticated_read_learning_entries"
    ON agent_learning_entries FOR SELECT
    USING (auth.role() = 'authenticated');

CREATE POLICY "authenticated_read_learning_compacted"
    ON agent_learning_compacted FOR SELECT
    USING (auth.role() = 'authenticated');

COMMIT;
