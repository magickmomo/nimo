-- Isolated, additive shadow telemetry; begin at the current journal head.
CREATE TABLE IF NOT EXISTS affect_shadow_cursor (
 id INTEGER PRIMARY KEY CHECK(id=1),
 event_id INTEGER NOT NULL,
 stopped INTEGER NOT NULL DEFAULT 0 CHECK(stopped IN (0,1))
);
INSERT OR IGNORE INTO affect_shadow_cursor(id,event_id)
 SELECT 1,COALESCE(MAX(id),0) FROM events;
CREATE TABLE IF NOT EXISTS affect_shadow_live (
 event_id INTEGER PRIMARY KEY,
 observed_at INTEGER NOT NULL,
 action TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('claimed','applied','skipped','error')),
 claimed_at INTEGER NOT NULL,
 day TEXT NOT NULL,
 charged INTEGER NOT NULL CHECK(charged>=0),
 model TEXT NOT NULL,
 state_json TEXT,
 appraisal_json TEXT,
 error TEXT,
 input_tokens INTEGER,
 output_tokens INTEGER
);
CREATE INDEX IF NOT EXISTS affect_shadow_live_day ON affect_shadow_live(day);
CREATE INDEX IF NOT EXISTS affect_shadow_live_status ON affect_shadow_live(status,claimed_at);
