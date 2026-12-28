-- An immutable submission and its independently evaluated outcome. Pending
-- projects remain open; the project row is closed only by a verified review.
CREATE TABLE IF NOT EXISTS project_completion_reviews (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 project_id INTEGER NOT NULL REFERENCES nimo_projects(id),
 status TEXT NOT NULL CHECK(status IN ('pending','completed','needs_evidence','revise','cancelled')),
 project_status TEXT NOT NULL CHECK(project_status IN ('active','paused')),
 pending_note TEXT NOT NULL,
 pending_step TEXT NOT NULL,
 claim TEXT NOT NULL,
 evidence_ids TEXT NOT NULL,
 resolution_json TEXT,
 resolution_key TEXT,
 submitted_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 resolved_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS project_completion_one_pending
 ON project_completion_reviews(project_id) WHERE status='pending';
CREATE INDEX IF NOT EXISTS project_completion_pending_order
 ON project_completion_reviews(status,id);
CREATE INDEX IF NOT EXISTS project_completion_recent_resolution
 ON project_completion_reviews(resolved_at DESC,id DESC) WHERE resolved_at IS NOT NULL;
-- Browser result is private evidence, not a public journal receipt. No source,
-- localStorage values or visitor messages are copied into the project ledger.
CREATE TABLE IF NOT EXISTS project_browser_evidence (
 event_id INTEGER PRIMARY KEY REFERENCES events(id),
 slug TEXT NOT NULL,
 release_revision TEXT NOT NULL,
 observation_json TEXT NOT NULL
);
