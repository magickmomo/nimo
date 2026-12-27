import type {EntityRef} from "./entity-identity";

/** Read identity metadata only for bounded candidate journal IDs. Both the
 * live hourly controller and the isolated replay hook use the same receipts. */
export async function withReceiptEntities<T extends {id:number;entities?:EntityRef[];sketchTitleAliases?:string[]}>(db:D1Database,candidates:readonly T[]):Promise<T[]>{
 if(!candidates.length)return [];
 const rows=await db.prepare("SELECT event_id,json_extract(outcome_json,'$.entities') AS entities,json_extract(outcome_json,'$.sketchTitleAliases') AS sketchTitleAliases FROM episodic_memory WHERE event_id IN (SELECT value FROM json_each(?))")
   .bind(JSON.stringify(candidates.map(e=>e.id))).all<{event_id:number;entities:string|null;sketchTitleAliases:string|null}>();
 const metadata=new Map(rows.results.map(r=>[r.event_id,{...(r.entities?{entities:JSON.parse(r.entities) as EntityRef[]}:{}),...(r.sketchTitleAliases?{sketchTitleAliases:JSON.parse(r.sketchTitleAliases) as string[]}:{})}]));
 return candidates.map(e=>metadata.has(e.id)?{...e,...metadata.get(e.id)}:e);
}
