import type { ActionOutcome, OutcomeChange } from "../turn/action-outcome";

export const key = (action: string, target: string, condition = "") =>
  JSON.stringify([action, target, condition]);
export type Effect = {
  metric: OutcomeChange["metric"];
  samples: number;
  total: number;
  minimum: number;
  maximum: number;
};
export type Evidence = { outcome: ActionOutcome; observations: number; effects: Effect[] };

/** Batch the latest evidence link and all its measurements. A replay or older
 * event makes the first statement a no-op, so changes() also skips its deltas. */
export async function rememberActionOutcome(db: D1Database, eventId: number, outcome: ActionOutcome) {
  if (!Number.isSafeInteger(eventId) || eventId <= 0) return;
  const changes =
    outcome.result === "applied"
      ? outcome.changes.filter((c) => !c.censored && Number.isFinite(c.delta))
      : [];
  if (outcome.result === "applied" && !changes.length && !outcome.transitions?.length) return;
  const id = key(outcome.action, outcome.target, outcome.result === "blocked" ? outcome.condition : "");
  const write = db
    .prepare(
      `INSERT INTO action_outcomes (lookup_key,event_id,observations,outcome_json)
    VALUES (?,?,1,?)
    ON CONFLICT(lookup_key) DO UPDATE SET event_id=excluded.event_id,
      observations=action_outcomes.observations+1,outcome_json=excluded.outcome_json
    WHERE excluded.event_id>action_outcomes.event_id`,
    )
    .bind(id, eventId, JSON.stringify(outcome));
  if (!changes.length) {
    await write.run();
    return;
  }
  const aggregate = db
    .prepare(
      `INSERT INTO action_effects (lookup_key,metric,samples,total,minimum,maximum)
    SELECT ?,value->>'metric',1,value->>'delta',value->>'delta',value->>'delta'
    FROM json_each(?) WHERE changes()=1
    ON CONFLICT(lookup_key,metric) DO UPDATE SET samples=samples+1,
      total=total+excluded.total,minimum=min(minimum,excluded.minimum),maximum=max(maximum,excluded.maximum)`,
    )
    .bind(id, JSON.stringify(changes));
  await db.batch([write, aggregate]);
}

type Row = Effect & { lookup_key: string; outcome_json: string; observations: number };
export async function readEvidence(
  db: D1Database,
  keys: string[],
  carried: string[],
  locations: string[],
): Promise<Map<string, Evidence>> {
  const evidence = new Map<string, Evidence>();
  const related = carried.length && locations.length;
  if (!keys.length && !related) return evidence;
  const indirect = related
    ? ` OR a.lookup_key IN (
    SELECT lookup_key FROM action_outcomes
    WHERE json_extract(outcome_json,'$.target') IN (SELECT value FROM json_each(?))
      AND json_extract(outcome_json,'$.location') IN (SELECT value FROM json_each(?))
    ORDER BY json_extract(outcome_json,'$.target'),json_extract(outcome_json,'$.location') LIMIT 16
  )`
    : "";
  const rows = await db
    .prepare(
      `SELECT a.lookup_key,a.outcome_json,a.observations,
    e.metric,e.samples,e.total,e.minimum,e.maximum FROM action_outcomes a
    LEFT JOIN action_effects e ON e.lookup_key=a.lookup_key
    WHERE a.lookup_key IN (${keys.map(() => "?").join(",") || "NULL"})${indirect} ORDER BY a.lookup_key,e.metric`,
    )
    .bind(...keys, ...(related ? [JSON.stringify(carried), JSON.stringify(locations)] : []))
    .all<Row>();
  for (const row of rows.results) {
    const entry: Evidence = evidence.get(row.lookup_key) ?? {
      outcome: JSON.parse(row.outcome_json),
      observations: row.observations,
      effects: [],
    };
    if (row.metric) entry.effects.push(row);
    evidence.set(row.lookup_key, entry);
  }
  return evidence;
}
