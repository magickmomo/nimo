-- Private metadata projection; source remains in Workshop Git repositories.
CREATE TABLE IF NOT EXISTS website_lifecycle (
 slug TEXT PRIMARY KEY,
 revision TEXT NOT NULL,
 stage TEXT NOT NULL CHECK(stage IN ('empty','draft_saved','reviewed','validated','release_committed')),
 release_revision TEXT,
 released_draft_revision TEXT,
 updated_at TEXT NOT NULL
);
