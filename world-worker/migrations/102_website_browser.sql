-- Browser activity is distinct from source/release milestones; private state is per project.
CREATE TABLE IF NOT EXISTS website_browser_state (
 slug TEXT PRIMARY KEY,
 storage_json TEXT NOT NULL DEFAULT '{}',
 release_revision TEXT NOT NULL,
 opens INTEGER NOT NULL DEFAULT 0,
 interactions INTEGER NOT NULL DEFAULT 0,
 last_issue TEXT,
 last_used_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS website_browser_budget (
 utc_day TEXT PRIMARY KEY,
 attempts INTEGER NOT NULL CHECK(attempts >= 0 AND attempts <= 6)
);
