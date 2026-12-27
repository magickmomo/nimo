import type {EntityRef} from "./entity-identity";

/** Read identity metadata only for bounded candidate journal IDs. Both the
 * live hourly controller and the isolated replay hook use the same receipts. */
export async function withReceiptEntities<T extends {id:number;entities?:EntityRef[]}>(db:D1Database,candidates:readonly T[]):Promise<T[]>{
 if(!candidates.length)return [];
 const rows=await db.prepare("SELECT event_id,json_extract(outcome_json,'$.entities') AS entities FROM episodic_memory WHERE event_id IN (SELECT value FROM json_each(?))")
   .bind(JSON.stringify(candidates.map(e=>e.id))).all<{event_id:number;entities:string|null}>();
 const refs=new Map(rows.results.filter(r=>r.entities!==null).map(r=>[r.event_id,JSON.parse(r.entities!) as EntityRef[]]));
 return candidates.map(e=>refs.has(e.id)?{...e,entities:refs.get(e.id)}:e);
}
