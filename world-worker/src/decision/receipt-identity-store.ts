import {isWebsiteEvent,isBrowserEvent} from "./website-proof-contract";
import type {EntityRef} from "./entity-identity";
export type WebsiteReceiptIdentity={slug:string;revision:string;firstDraft:boolean};

/** Read identity metadata only for bounded candidate journal IDs. Both the
 * live hourly controller and the isolated replay hook use the same receipts. */
export async function withReceiptEntities<T extends {id:number;entities?:EntityRef[];sketchTitleAliases?:string[];websiteReceipt?:WebsiteReceiptIdentity;action?:string|null}>(db:D1Database,candidates:readonly T[],stableWebsites=false):Promise<T[]>{
 if(!candidates.length)return [];
 const rows=await db.prepare("SELECT event_id,json_extract(outcome_json,'$.entities') AS entities,json_extract(outcome_json,'$.sketchTitleAliases') AS sketchTitleAliases FROM episodic_memory WHERE event_id IN (SELECT value FROM json_each(?))")
   .bind(JSON.stringify(candidates.map(e=>e.id))).all<{event_id:number;entities:string|null;sketchTitleAliases:string|null}>();
 const metadata=new Map(rows.results.map(r=>[r.event_id,{...(r.entities?{entities:JSON.parse(r.entities) as EntityRef[]}:{}),...(r.sketchTitleAliases?{sketchTitleAliases:JSON.parse(r.sketchTitleAliases) as string[]}:{})}]));
 const websiteIds=stableWebsites?candidates.filter(e=>isWebsiteEvent(e.action)||isBrowserEvent(e.action)).map(e=>e.id):[];
 const websiteRows=websiteIds.length?(await db.prepare("SELECT event_id,slug,revision,first_draft FROM website_receipt_identity WHERE event_id IN (SELECT value FROM json_each(?))")
  .bind(JSON.stringify(websiteIds)).all<{event_id:number;slug:string;revision:string;first_draft:number}>()).results:[];
 const identities=new Map(websiteRows.map(r=>[r.event_id,{slug:r.slug,revision:r.revision,firstDraft:r.first_draft===1}]));
 return candidates.map(e=>({...e,...metadata.get(e.id),...(identities.has(e.id)?{websiteReceipt:identities.get(e.id)}:{})}));
}
