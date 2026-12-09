-- Additive, private observation-only ledger. Apply before enabling AFFECT_SHADOW.
CREATE TABLE IF NOT EXISTS affect_shadow (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 source_key TEXT NOT NULL UNIQUE,
 observed_at INTEGER NOT NULL,
 action TEXT NOT NULL,
 state_json TEXT NOT NULL,
 appraisal_json TEXT
);
