-- One row per measured dimension, independent of how many turns have elapsed.
CREATE TABLE IF NOT EXISTS action_effects (
  lookup_key TEXT NOT NULL,
  metric TEXT NOT NULL,
  samples INTEGER NOT NULL CHECK(samples > 0),
  total REAL NOT NULL,
  minimum REAL NOT NULL,
  maximum REAL NOT NULL,
  PRIMARY KEY (lookup_key, metric)
) WITHOUT ROWID;

-- 048 retained only the last event. Do not multiply that value by its lifetime count.
INSERT OR IGNORE INTO action_effects
SELECT a.lookup_key, j.value->>'metric', 1, j.value->>'delta', j.value->>'delta', j.value->>'delta'
FROM action_outcomes a, json_each(a.outcome_json,'$.changes') j
WHERE coalesce(j.value->>'censored',0)=0 AND json_type(j.value,'$.delta') IN ('integer','real');

-- Discover interactions at reachable objects by carried target, even when
-- that interaction is absent from the current local menu.
CREATE INDEX IF NOT EXISTS action_outcomes_by_target_location ON action_outcomes (
  json_extract(outcome_json,'$.target'), json_extract(outcome_json,'$.location')
);
