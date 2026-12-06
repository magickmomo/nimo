-- Fresh World 005 cognitive store. Uses the canonical event and memory tables.
CREATE TABLE IF NOT EXISTS events (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 kind TEXT NOT NULL,
 content TEXT NOT NULL,
 action TEXT
);
CREATE INDEX IF NOT EXISTS events_latest ON events(id DESC);
-- Date-bounded public journal windows should not walk old hidden events by ID.
-- Keep the predicate in sync with the journal's public visibility filter.
CREATE INDEX IF NOT EXISTS events_public_created_at ON events(created_at DESC, id DESC)
WHERE (kind IN ('thought','tool','belief','identity') OR (kind='world' AND action='ORACLE_WHISPER') OR (kind='system' AND action IN ('WAKE','SLEEP')))
  AND (action IS NULL OR action <> 'REQUEST');
-- Existing production database has an earlier consolidated_memories schema
-- (topic, summary, lesson, evidence_ids). Migration 013 cannot ALTER it because
-- CREATE TABLE IF NOT EXISTS leaves the old table untouched.
-- Create a v2 canonical ledger WITHOUT dropping/changing the legacy records.
CREATE TABLE IF NOT EXISTS consolidated_memories_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject TEXT NOT NULL UNIQUE,
  statement TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('experience','object','food','place','knowledge')),
  confidence REAL NOT NULL CHECK(confidence BETWEEN 0 AND 1),
  status TEXT NOT NULL DEFAULT 'tentative' CHECK(status IN ('tentative','established','contradicted','retired')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  reviewed_at TEXT,
  superseded_by INTEGER REFERENCES consolidated_memories_v2(id)
);
CREATE INDEX IF NOT EXISTS consolidated_memories_v2_status ON consolidated_memories_v2(status,updated_at DESC);
CREATE TABLE IF NOT EXISTS memory_evidence_v2 (
  memory_id INTEGER NOT NULL REFERENCES consolidated_memories_v2(id),
  event_id INTEGER NOT NULL REFERENCES events(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(memory_id,event_id)
);
CREATE INDEX IF NOT EXISTS memory_evidence_v2_event ON memory_evidence_v2(event_id);

-- 025: Hourly LLM consolidation cursor.
-- Initial cursor begins at the START OF THE CURRENT HOUR, so the first\n-- scheduled review covers precisely that hour once completed (not two hours).
-- Older journals are preserved and may be backfilled separately if desired.
-- This migration is safe to re-run; existing progress is never reset.
CREATE TABLE IF NOT EXISTS personal_memory_cursor (
  id INTEGER PRIMARY KEY CHECK(id=1),
  last_event_id INTEGER NOT NULL DEFAULT 0 CHECK(last_event_id>=0),
  last_completed_hour TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT OR IGNORE INTO personal_memory_cursor(id,last_event_id,last_completed_hour)
SELECT 1,COALESCE(MAX(id),0),
  strftime('%Y-%m-%dT%H:00:00.000Z','now')
FROM events
WHERE created_at < strftime('%Y-%m-%dT%H:00:00.000Z','now');
-- Legacy rows retain their existing values and have no asserted memory kind.
ALTER TABLE consolidated_memories_v2 ADD COLUMN memory_kind TEXT
  CHECK(memory_kind IN ('semantic','reflective'));
ALTER TABLE memory_evidence_v2 ADD COLUMN relationship TEXT NOT NULL DEFAULT 'supports'
  CHECK(relationship IN ('supports','contradicts_prior'));

CREATE TABLE personal_memory_batch_lock (
  id INTEGER PRIMARY KEY CHECK(id=1),
  token TEXT,
  expires_at TEXT
);
INSERT INTO personal_memory_batch_lock(id) VALUES(1);

-- The journal event is the evidence identity. Additional observations are
-- stored here so claims can cite the same durable ID across every capability.
CREATE TABLE episodic_memory (
  event_id INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
  decision_key TEXT,
  subject TEXT NOT NULL,
  context_json TEXT NOT NULL CHECK(json_valid(context_json)),
  outcome_json TEXT NOT NULL CHECK(json_valid(outcome_json))
);

CREATE TABLE personal_memory_batch_runs (
  run_id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  from_event_id INTEGER NOT NULL,
  through_event_id INTEGER NOT NULL,
  scanned INTEGER NOT NULL,
  stored INTEGER NOT NULL,
  summary TEXT NOT NULL,
  usage_json TEXT NOT NULL CHECK(json_valid(usage_json))
);
CREATE TABLE IF NOT EXISTS api_budget_calls (
 id TEXT PRIMARY KEY, day TEXT NOT NULL, month TEXT NOT NULL, purpose TEXT NOT NULL,
 model TEXT NOT NULL, reserved INTEGER NOT NULL CHECK(reserved>0),
 charged INTEGER NOT NULL CHECK(charged>=0), status TEXT NOT NULL,
 input_tokens INTEGER, output_tokens INTEGER
);
CREATE INDEX IF NOT EXISTS api_budget_day ON api_budget_calls(day);
CREATE INDEX IF NOT EXISTS api_budget_month ON api_budget_calls(month);
CREATE TABLE IF NOT EXISTS api_budget_stop (id INTEGER PRIMARY KEY CHECK(id=1), reason TEXT NOT NULL);
-- Nimo 003.2A: observation history, agent-owned object notes and action monitor.
-- Additive; does not reset the world, journal, goals or inspection counts.
CREATE TABLE IF NOT EXISTS object_observations (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 object_id TEXT NOT NULL,
 observed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 properties_json TEXT NOT NULL,
 comparison TEXT NOT NULL CHECK(comparison IN ('first','unchanged','changed')),
 changed_properties TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS object_observations_lookup
 ON object_observations(object_id,id DESC);
CREATE TABLE IF NOT EXISTS object_notes (
 object_id TEXT PRIMARY KEY,
 label TEXT NOT NULL DEFAULT '',
 note TEXT NOT NULL DEFAULT '',
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS object_observation_counts (
  object_id TEXT PRIMARY KEY,
  total INTEGER NOT NULL DEFAULT 0
);
INSERT INTO object_observation_counts(object_id,total)
  SELECT object_id,COUNT(*) FROM object_observations WHERE 1 GROUP BY object_id
  ON CONFLICT(object_id) DO UPDATE SET total=excluded.total;
CREATE TRIGGER IF NOT EXISTS object_observations_count_insert
AFTER INSERT ON object_observations
BEGIN
  INSERT INTO object_observation_counts(object_id,total) VALUES(NEW.object_id,1)
    ON CONFLICT(object_id) DO UPDATE SET total=total+1;
END;
