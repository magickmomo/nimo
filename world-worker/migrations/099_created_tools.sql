-- Private Nimo-created tool registry. No live activation from this migration.
CREATE TABLE IF NOT EXISTS created_tools (
 id TEXT PRIMARY KEY, description TEXT NOT NULL, source TEXT NOT NULL,
 revision INTEGER NOT NULL, tested INTEGER NOT NULL CHECK(tested IN (0,1)),
 registered INTEGER NOT NULL CHECK(registered IN (0,1))
);
CREATE TABLE IF NOT EXISTS created_tool_daily (
 day TEXT PRIMARY KEY, runs INTEGER NOT NULL CHECK(runs BETWEEN 0 AND 20)
);
