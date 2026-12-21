/** Nimo's lived, evidence-backed memories. Oracle answers are reference research,
 * retained in oracle_queries instead of competing with world experiences. */
export type MemoryRow = {
  id:number; subject:string; statement:string; category:string; confidence:number;
  memory_kind?:string|null; status:string; created_at:string; updated_at:string; reviewed_at:string|null;
  evidence_count:number;
  reinforcement_hours:number;
  need_evidence_json?:string|null;
};
export const MAX_ACTIVE_MEMORIES=24;

/** Only lived memories count towards the 24 active slots. Archived research
 * remains accessible through Oracle history, and retired records remain in D1. */
export async function consolidatedMemories(db:D1Database):Promise<MemoryRow[]> {
  const result=await db.prepare(`SELECT m.id,m.subject,m.statement,m.category,m.confidence,m.status,m.memory_kind,
      m.created_at,m.updated_at,m.reviewed_at,
      (SELECT COUNT(*) FROM memory_evidence_v2 e WHERE e.memory_id=m.id) AS evidence_count,
      (SELECT COUNT(DISTINCT substr(ev.created_at,1,13))
        FROM memory_evidence_v2 me JOIN events ev ON ev.id=me.event_id
        WHERE me.memory_id=m.id) AS reinforcement_hours
      FROM consolidated_memories_v2 m
      WHERE m.status NOT IN ('retired','contradicted') AND m.category!='knowledge'
      ORDER BY m.updated_at DESC,m.id DESC LIMIT ?`)
    .bind(MAX_ACTIVE_MEMORIES).all<MemoryRow>();
  return result.results;
}
/** Only critical decisions inspect evidence, with four indexed links per
 * established memory and no scan of the journal or older links. */
export async function recallMemories(db:D1Database, includeNeedEvidence=false):Promise<MemoryRow[]>{
  const result=await db.prepare(`WITH active AS (
    SELECT id,subject,statement,category,confidence,status,memory_kind,created_at,updated_at,reviewed_at
    FROM consolidated_memories_v2 WHERE status NOT IN ('retired','contradicted') AND category!='knowledge'
    ORDER BY updated_at DESC,id DESC LIMIT ?
  ), protected AS (
    SELECT m.id,m.subject,m.statement,m.category,m.confidence,
      CASE WHEN m.status='retired' THEN 'established' ELSE m.status END AS status,
      m.memory_kind,m.created_at,m.updated_at,m.reviewed_at
    -- SQLite must visit the bounded retained IDs before evaluating evidence.
    FROM durable_personal_memories p CROSS JOIN consolidated_memories_v2 m ON m.id=p.memory_id
    WHERE m.status IN ('established','retired') AND m.superseded_by IS NULL
      AND m.confidence>=0.8 AND coalesce(m.memory_kind,'semantic')='semantic'
      AND NOT EXISTS (SELECT 1 FROM memory_evidence_v2 c
        WHERE c.memory_id=m.id AND c.relationship='contradicts_prior'
          AND c.event_id>(SELECT MAX(s.event_id) FROM memory_evidence_v2 s
            WHERE s.memory_id=m.id AND s.relationship='supports'))
      AND m.id NOT IN (SELECT id FROM active)
    ORDER BY (m.confidence+0.06*MIN(6,p.evidence_hours-1)) DESC,
      p.evidence_hours DESC,p.retained_on DESC,m.id DESC LIMIT 24
  ), candidates AS (
    SELECT * FROM active UNION ALL SELECT * FROM protected
  )
  SELECT m.*,0 AS evidence_count,0 AS reinforcement_hours,
    CASE WHEN ? AND m.status='established' AND coalesce(m.memory_kind,'semantic')='semantic'
      THEN (
        SELECT json_group_array(json_object('eventId',e.id,'action',e.action,'outcome',json(ep.outcome_json)))
        FROM (SELECT event_id,relationship FROM memory_evidence_v2 WHERE memory_id=m.id
              ORDER BY event_id DESC LIMIT 4) links
        JOIN episodic_memory ep ON ep.event_id=links.event_id
        JOIN events e ON e.id=links.event_id
        WHERE e.kind='tool' AND links.relationship='supports'
      ) END AS need_evidence_json
    FROM candidates m ORDER BY m.updated_at DESC,m.id DESC`).bind(MAX_ACTIVE_MEMORIES,Number(includeNeedEvidence)).all<MemoryRow>();
  return result.results;
}
export async function recallEvidenceIds(db:D1Database,id:number){
  const r=await db.prepare("SELECT event_id AS id FROM memory_evidence_v2 WHERE memory_id=? ORDER BY event_id DESC LIMIT 4").bind(id).all<{id:number}>();
  return r.results.map(row=>row.id);
}

export async function memoryEvidence(db:D1Database,id:number) {
  const r=await db.prepare(`SELECT e.id,e.created_at,e.kind,e.action,e.content,me.relationship
    FROM memory_evidence_v2 me JOIN events e ON e.id=me.event_id
    WHERE me.memory_id=? ORDER BY e.id DESC LIMIT 30`).bind(id).all();
  return r.results;
}

/** Retain the strongest 24 active personal memories.
 * The number of distinct UTC hours with linked evidence represents independent
 * opportunities for reinforcement. Ten events from one burst count as one
 * hour; observations across multiple hours provide stronger retention.
 *
 * Score = confidence + 0.06 per additional evidence hour, capped at six extra
 * hours (0.36). The modest, bounded bonus helps reinforced memories survive
 * competition without making them permanently immune to retirement. An
 * unsupported or stale memory can still give way to stronger experiences.
 *
 * Eviction only changes status to 'retired'; the statement and all linked
 * evidence remain in D1. This SQL runs in the SAME transaction as new evidence
 * insertions, including reactivation of an earlier retired subject.
 */
export const pruneOverflowSql=`WITH support AS (
    SELECT m.id,m.confidence,m.updated_at,
      COUNT(DISTINCT substr(e.created_at,1,13)) AS evidence_hours
    FROM consolidated_memories_v2 m
    LEFT JOIN memory_evidence_v2 me ON me.memory_id=m.id
    LEFT JOIN events e ON e.id=me.event_id
    WHERE m.category!='knowledge' AND m.status NOT IN ('retired','contradicted')
    GROUP BY m.id
  ), ranked AS (
    SELECT id,ROW_NUMBER() OVER (
      ORDER BY (confidence + 0.06 * MIN(6,MAX(0,evidence_hours-1))) DESC,
        evidence_hours DESC,updated_at DESC,id DESC
    ) AS rank
    FROM support
  )
  UPDATE consolidated_memories_v2
  SET status='retired',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE id IN (SELECT id FROM ranked WHERE rank > ${MAX_ACTIVE_MEMORIES})`;
