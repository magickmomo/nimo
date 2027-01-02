// Persisted entity identities are scoped by kind; labels are aliases, never IDs.
// Keep this independent of model schemas and journal wording so both goal
// controllers can use the same resolver and receipt matcher.
import {ITEM_REGISTRY,isItemKind} from "../../../shared/world-model/item-registry.ts";

export type EntityRef = `${"sketch"|"item"|"plot"|"patch"|"object"|"draft"}:${string}`;
export type EntityCatalogue = {sketchbook?:{active?:{id:number;title:string}|null;drawings?:readonly {id:number;title:string;status?:string}[]}};
export type Requirement={action:string;contains:string|null};
const sketchEvents=new Set(["SKETCH_STARTED","SKETCH_DRAWN","SKETCH_FINISHED","GALLERY_ARTWORK_HUNG"]);
const itemEvents=new Set(["PICK_OK","EAT_OK","SELL_ITEM_OK","PURCHASE_OK","FLOWERS_PICKED","FLOWER_SEED_PLANTED","PLANT_SEED_OK","HARVEST_CROP_OK"]);
const plotEvents=new Set(["PLANT_SEED_OK","WATER_PLOT_OK","HARVEST_CROP_OK"]);
const patchEvents=new Set(["FLOWERS_PICKED","FLOWER_SEED_PLANTED","WILDFLOWER_PATCH_MOVED","WILDFLOWER_PATCH_CLEARED"]);
const objectEvents=new Set(["PICK_OK","INSPECT_OK","OBJECT_NOTE_OK"]);
const lower=(s:string)=>s.trim().toLowerCase();
export function entityTarget(action:string,target:string,catalogue?:EntityCatalogue):EntityRef|undefined{
 const value=lower(target);
 // Explicit refs must be compared in their own namespace, even if wrong.
 if(/^(sketch|item|plot|patch|object|draft):[^:]+$/.test(value))return value as EntityRef;
 if(sketchEvents.has(action)){
   if(action==="SKETCH_STARTED")return;
   const id=/^#?([1-9]\d*)$/.exec(value)?.[1];
   if(id)return `sketch:${id}`;
   const active=catalogue?.sketchbook?.active;
   const known=(action==="SKETCH_DRAWN"||action==="SKETCH_FINISHED")&&active?[active]:
     (catalogue?.sketchbook?.drawings??[]).filter(d=>action!=="GALLERY_ARTWORK_HUNG"||d.status===undefined||d.status==="finished");
   const ids=[...new Set(known.filter(d=>lower(d.title)===value).map(d=>d.id))];
   if(ids.length===1)return `sketch:${ids[0]}`;
 }
 if((plotEvents.has(action)||objectEvents.has(action))&&/^plot_[a-z0-9_]+$/.test(value))return `plot:${value}`;
 if((patchEvents.has(action)||objectEvents.has(action))&&/^wildflowers_[a-z0-9_]+$/.test(value))return `patch:${value}`;
 if(itemEvents.has(action)&&isItemKind(value))return `item:${value}`;
 if(objectEvents.has(action)&&/^[a-z]+_[a-z0-9_]+$/.test(value))return `object:${value}`;
 if(itemEvents.has(action)){
   // "crop" is a category in hourly sale proofs. Turnip is the stored item ID.
   if(value==="crop"&&action==="SELL_ITEM_OK")return;
   const kind=isItemKind(value)?value:Object.keys(ITEM_REGISTRY).find(k=>lower(ITEM_REGISTRY[k as keyof typeof ITEM_REGISTRY].label)===value);
   if(kind)return `item:${kind}`;
 }
 if(action==="TERMINAL_DRAFT_SAVED"&&/^[a-z0-9-]+$/.test(value))return `draft:${value}`;
}
export function receiptRefs(action:string,targets:readonly string[],sketch?:{id:number}):EntityRef[]{
 if(sketch&&sketchEvents.has(action))return [`sketch:${sketch.id}`];
 const refs=targets.flatMap(target=>{const ref=entityTarget(action,target);return ref?[ref]:[];});
 // An actor sale target is an exact inventory ID, including legacy crop.
 if(action==="SELL_ITEM_OK"&&targets.includes("crop"))refs.push("item:crop");
 return [...new Set(refs)];
}
export function matchesEntityTarget(action:string,target:string,refs:readonly EntityRef[],aliases:readonly string[],catalogue?:EntityCatalogue):boolean{
 const ref=entityTarget(action,target,catalogue);
 return ref!==undefined?refs.includes(ref):aliases.some(a=>lower(a)===lower(target));
}
// Resolve once, while the named work is in perception. Creation titles stay
// unresolved until a committed creation supplies the ID, even on duplicates.
export function bindRequirements<T extends Requirement>(events:readonly T[],catalogue:EntityCatalogue):T[]{
 const pending=new Set<string>();
 return events.map(event=>{
   const target=event.contains;
   if(target===null)return event;
   if(event.action==="SKETCH_STARTED"){pending.add(lower(target));return event;}
   if(sketchEvents.has(event.action)&&pending.has(lower(target)))return event;
   const ref=entityTarget(event.action,target,catalogue);
   // A name absent/ambiguous at selection cannot silently bind to another
   // drawing later when the limited catalogue changes.
   return ref?{...event,contains:ref}:sketchEvents.has(event.action)?{...event,contains:"sketch:unresolved"}:event;
 });
}
// Apply at the creation receipt, not at planning or by matching a later
// title. The next creation with the same alias begins a new identity scope.
export function pinCreatedEntity<T extends Requirement>(events:readonly T[],index:number,title:string,ref:EntityRef):T[]{
 const current=events[index];
 if(current?.action!=="SKETCH_STARTED"||current.contains===null||lower(current.contains)!==lower(title))return [...events];
 let within=true;
 return events.map((event,i)=>{
   if(i<=index)return event;
   if(event.action==="SKETCH_STARTED"&&event.contains!==null&&lower(event.contains)===lower(title))within=false;
   return within&&sketchEvents.has(event.action)&&event.contains!==null&&lower(event.contains)===lower(title)?{...event,contains:ref}:event;
 });
}
