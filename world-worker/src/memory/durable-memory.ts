/** Daily retention of supported personal memories. No model call is needed.
 * A pin references the live memory, so corrections remain visible. */
export const DURABLE_MEMORY_LIMIT=96;
export const DURABLE_RECALL_LIMIT=24;

export async function reviewDurableMemories(db:D1Database,now=new Date()){
  const end=new Date(now);
  end.setUTCHours(0,0,0,0);
  const start=new Date(end.getTime()-86_400_000);
  const day=start.toISOString().slice(0,10);
  const from=start.toISOString(),until=end.toISOString();
  if(await db.prepare("SELECT day FROM durable_memory_reviews WHERE day=?").bind(day).first())
    return {day,reviewed:false};
  // A unique day claim and all changes commit together. A retried review
  // cannot add duplicates or change the original day's selection.
  const result=await db.batch([
    db.prepare("INSERT OR IGNORE INTO durable_memory_reviews(day,retained) VALUES(?,0)").bind(day),
    db.prepare(`INSERT INTO durable_personal_memories(memory_id,retained_on,evidence_hours)
      SELECT m.id,?,COUNT(DISTINCT substr(e.created_at,1,13)) AS hours
      FROM consolidated_memories_v2 m
      JOIN memory_evidence_v2 l ON l.memory_id=m.id AND l.relationship='supports'
      JOIN events e ON e.id=l.event_id AND e.kind='tool'
      WHERE changes()=1 AND m.id IN (
        SELECT id FROM consolidated_memories_v2
        WHERE status IN ('established','retired') AND coalesce(memory_kind,'semantic')='semantic'
          AND category!='knowledge' AND confidence>=0.8
          AND NOT EXISTS (SELECT 1 FROM memory_evidence_v2 c
            WHERE c.memory_id=consolidated_memories_v2.id AND c.relationship='contradicts_prior'
              AND c.event_id>(SELECT MAX(s.event_id) FROM memory_evidence_v2 s
                WHERE s.memory_id=consolidated_memories_v2.id AND s.relationship='supports'))
          AND ((reviewed_at>=? AND reviewed_at<?) OR status='established')
        ORDER BY reviewed_at DESC,id DESC LIMIT 128
      )
      GROUP BY m.id HAVING COUNT(DISTINCT substr(e.created_at,1,13))>=2
      ON CONFLICT(memory_id) DO UPDATE SET retained_on=excluded.retained_on,
        evidence_hours=excluded.evidence_hours`).bind(day,from,until),
    db.prepare(`DELETE FROM durable_personal_memories WHERE memory_id IN (
      SELECT p.memory_id FROM durable_personal_memories p
      JOIN consolidated_memories_v2 m ON m.id=p.memory_id
      WHERE m.status='contradicted' OR m.superseded_by IS NOT NULL
    )`),
    db.prepare(`DELETE FROM durable_personal_memories WHERE memory_id IN (
      SELECT p.memory_id FROM durable_personal_memories p
      JOIN consolidated_memories_v2 m ON m.id=p.memory_id
      ORDER BY (m.confidence+0.06*MIN(6,p.evidence_hours-1)) DESC,
        p.evidence_hours DESC,p.retained_on DESC,p.memory_id DESC
      LIMIT -1 OFFSET ?
    )`).bind(DURABLE_MEMORY_LIMIT),
    db.prepare(`UPDATE durable_memory_reviews SET retained=(
      SELECT COUNT(*) FROM durable_personal_memories WHERE retained_on=?
    ) WHERE day=?`).bind(day,day),
  ]);
  return {day,reviewed:result[0].meta.changes===1};
}
