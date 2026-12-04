-- Drafts are owner-only and do not create public journal entries.
CREATE TABLE IF NOT EXISTS social_drafts (
  draft_day TEXT PRIMARY KEY NOT NULL,
  created_at TEXT NOT NULL,
  text TEXT NOT NULL CHECK(length(text) > 0 AND length(CAST(text AS BLOB)) <= 3000),
  sketch_id INTEGER CHECK(sketch_id > 0)
);
