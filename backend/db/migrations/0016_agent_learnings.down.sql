-- Rollback migration 0016: Drop agent self-learning tables.
BEGIN;

DROP TABLE IF EXISTS agent_learning_compacted;
DROP TABLE IF EXISTS agent_learning_entries;

COMMIT;
