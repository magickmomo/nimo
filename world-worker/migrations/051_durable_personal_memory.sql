-- Daily retention protects a bounded set of supported personal memories.
-- The underlying memory and evidence remain authoritative and can be revised.
CREATE TABLE IF NOT EXISTS durable_personal_memories (
  memory_id INTEGER PRIMARY KEY REFERENCES consolidated_memories_v2(id),
  retained_on TEXT NOT NULL,
  evidence_hours INTEGER NOT NULL CHECK(evidence_hours >= 2)
);
CREATE TABLE IF NOT EXISTS durable_memory_reviews (
  day TEXT PRIMARY KEY NOT NULL,
  retained INTEGER NOT NULL DEFAULT 0
);
