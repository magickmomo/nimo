-- Owner-only cosmetic versions; independent from world state and journal.
CREATE TABLE IF NOT EXISTS character_appearance_versions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  appearance TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS character_appearance_created ON character_appearance_versions(created_at DESC,id DESC);
CREATE TABLE IF NOT EXISTS character_appearance_active (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  version_id TEXT REFERENCES character_appearance_versions(id)
);
