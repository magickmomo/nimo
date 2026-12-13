-- Small keyed projection of engine-verified outcomes; journal events remain evidence.
CREATE TABLE IF NOT EXISTS action_outcomes (
  lookup_key TEXT PRIMARY KEY NOT NULL,
  event_id INTEGER NOT NULL CHECK(event_id > 0),
  observations INTEGER NOT NULL CHECK(observations > 0),
  outcome_json TEXT NOT NULL CHECK(json_valid(outcome_json))
);
