-- Private, additive projection. Lifecycle remains the authority for status and revision.
CREATE TABLE IF NOT EXISTS website_artifact_profiles (
 slug TEXT PRIMARY KEY REFERENCES website_lifecycle(slug),
 purpose TEXT,
 creation_intention TEXT,
 related_project_id INTEGER
);
CREATE INDEX IF NOT EXISTS website_lifecycle_recent_idx ON website_lifecycle(CASE WHEN stage='release_committed' THEN 1 ELSE 0 END,updated_at DESC,slug);
CREATE INDEX IF NOT EXISTS website_artifact_project_idx ON website_artifact_profiles(related_project_id,slug);
CREATE TABLE IF NOT EXISTS website_artifact_terms (
 term TEXT NOT NULL,
 slug TEXT NOT NULL REFERENCES website_lifecycle(slug),
 PRIMARY KEY(term,slug)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS website_artifact_terms_by_slug ON website_artifact_terms(slug,term);
CREATE TABLE IF NOT EXISTS website_receipt_identity (
 event_id INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
 slug TEXT NOT NULL,
 revision TEXT NOT NULL,
 first_draft INTEGER NOT NULL CHECK(first_draft IN (0,1))
);
-- A monotonic marker prevents a deleted/recreated entrypoint counting as a new site.
CREATE TABLE IF NOT EXISTS website_draft_seen (
 slug TEXT PRIMARY KEY REFERENCES website_lifecycle(slug)
);
INSERT OR IGNORE INTO website_draft_seen(slug) SELECT slug FROM website_lifecycle
 WHERE stage<>'empty' OR release_revision IS NOT NULL;
-- Legacy sites have a verified identity but no inferred purpose or project.
INSERT OR IGNORE INTO website_artifact_profiles(slug) SELECT slug FROM website_lifecycle;
-- Existing slugs are validated lowercase hyphen-separated names. Store raw
-- terms and exact names; runtime lookup also searches normalized variants.
INSERT OR IGNORE INTO website_artifact_terms(term,slug)
 SELECT value,slug FROM website_lifecycle,json_each('["'||replace(slug,'-','","')||'"]')
 WHERE length(value)>=3;
INSERT OR IGNORE INTO website_artifact_terms(term,slug) SELECT slug,slug FROM website_lifecycle;
