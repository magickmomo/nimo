CREATE TABLE IF NOT EXISTS api_budget_calls (
 id TEXT PRIMARY KEY, day TEXT NOT NULL, month TEXT NOT NULL, purpose TEXT NOT NULL,
 model TEXT NOT NULL, reserved INTEGER NOT NULL CHECK(reserved>0),
 charged INTEGER NOT NULL CHECK(charged>=0), status TEXT NOT NULL,
 input_tokens INTEGER, output_tokens INTEGER
);
CREATE INDEX IF NOT EXISTS api_budget_day ON api_budget_calls(day);
CREATE INDEX IF NOT EXISTS api_budget_month ON api_budget_calls(month);
CREATE TABLE IF NOT EXISTS api_budget_stop (id INTEGER PRIMARY KEY CHECK(id=1), reason TEXT NOT NULL);
