import type { ExperienceEvent } from "../memory";
import type { WorldEvent } from "../../../shared/world-model/world";
export type EventRow = ExperienceEvent;
export const INTENTION_RATIONALE = "INTENTION_UPDATE";

// Preserve the public action value for clients; label goal updates separately.
const publicJournalEvent = (event:EventRow):EventRow & Pick<WorldEvent,"displayLabel"> =>
  event.action===INTENTION_RATIONALE ? {...event,action:"OBSERVE",displayLabel:"Goal updated"} : event;

export async function events(db: D1Database, count = 60) {
  const r = await db.prepare("SELECT id,created_at,kind,content,action FROM events ORDER BY id DESC LIMIT ?")
    .bind(count).all<EventRow>();
  return r.results;
}
/** Dashboard journal omits private conversations. The private Messages route
 * and model context keep the complete records in D1. */
export async function publicEvents(db:D1Database,count=60) {
  const result=await db.prepare(`SELECT id,created_at,kind,content,action FROM events INDEXED BY events_latest
    WHERE (kind IN ('thought','tool','belief','identity') OR (kind='world' AND action='ORACLE_WHISPER') OR (kind='system' AND action IN ('WAKE','SLEEP'))) AND (action IS NULL OR action <> 'REQUEST')
    ORDER BY id DESC LIMIT ?`).bind(count).all<EventRow>();
  return result.results.map(publicJournalEvent);
}
/** On-demand journal pagination. Keep private conversation events in Messages.
 * Stable keyset cursor avoids slow OFFSET scans and prevents duplicate rows.
 * The cutoff is anchored to the first page so paging doesn't drift.
 */
export async function journalPage(db:D1Database,window:string,before:number|null,until:string) {
  const seconds:Record<string,number>={"1h":3600,"6h":21600,"24h":86400,"all":0};
  if(!(window in seconds))throw new Error("Invalid journal window");
  const limit=60;
  const since=seconds[window] ? new Date(Date.parse(until)-seconds[window]*1000).toISOString() : null;
  const predicates=[
    "(kind IN ('thought','tool','belief','identity') OR (kind='world' AND action='ORACLE_WHISPER') OR (kind='system' AND action IN ('WAKE','SLEEP'))) AND (action IS NULL OR action <> 'REQUEST')",
    "created_at <= ?",
  ];
  const bindings:(string|number)[]=[until];
  if(since){predicates.push("created_at >= ?");bindings.push(since);}
  if(before!==null){predicates.push("id < ?");bindings.push(before);}
  // A bounded window should seek by time first. Keep the ID index for the
  // unbounded view, and preserve the existing ID ordering and cursor in both.
  const journalIndex=since ? "events_public_created_at" : "events_latest";
  const rows=await db.prepare(
    `SELECT id,created_at,kind,content,action FROM events INDEXED BY ${journalIndex}
      WHERE ${predicates.join(" AND ")} ORDER BY id DESC LIMIT ?`
  ).bind(...bindings,limit+1).all<EventRow>();
  const entries=rows.results.slice(0,limit).map(publicJournalEvent);
  return {events:entries,hasMore:rows.results.length>limit,
    nextCursor:entries.length?entries[entries.length-1].id:null,until,window};
}

/** Authored entries are already public journal events. Seek by action so
 * sparse entries don't require paging or scanning all other world activity. */
export async function writtenJournalPage(db:D1Database,before:number|null,until:string) {
  const limit=30;
  const rows=await db.prepare(
    `SELECT id,created_at,content FROM events INDEXED BY events_action_id
      WHERE action='WRITE_JOURNAL' AND kind='thought' AND created_at <= ?${before===null?"":" AND id < ?"}
      ORDER BY id DESC LIMIT ?`
  ).bind(...(before===null?[until,limit+1]:[until,before,limit+1]))
    .all<Pick<EventRow,"id"|"created_at"|"content">>();
  const entries=rows.results.slice(0,limit);
  return {view:"writing" as const,entries,hasMore:rows.results.length>limit,
    nextCursor:entries.at(-1)?.id??null,until};
}
