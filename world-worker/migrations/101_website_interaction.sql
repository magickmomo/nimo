-- A Terminal interaction is private engine-owned state, not a planner goal.
-- One open workspace at a time. Source and bounded review results stay in R2.
CREATE TABLE IF NOT EXISTS website_interaction (
 id INTEGER PRIMARY KEY CHECK(id=1),
 slug TEXT NOT NULL,
 revision TEXT NOT NULL,
 files_json TEXT NOT NULL,
 next_offset INTEGER,
 review_attempted INTEGER NOT NULL DEFAULT 0 CHECK(review_attempted IN (0,1)),
 review_issues INTEGER NOT NULL DEFAULT 0 CHECK(review_issues IN (0,1)),
 needs_refresh INTEGER NOT NULL DEFAULT 0 CHECK(needs_refresh IN (0,1)),
 result_key TEXT,
 updated_at TEXT NOT NULL
);
