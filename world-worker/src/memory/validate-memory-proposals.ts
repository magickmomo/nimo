import {describeMeal,readMealObservation} from "./measured-outcome";

/** Evidence and proposal validation for durable, lived memories. */
export type VerifiedEvent={id:number;created_at:string;kind:string;action:string;content:string;subject?:string|null;context_json?:string|null;outcome_json?:string|null};
export type ExistingMemory={id:number;subject:string;statement:string;category:string;status:string};
export type MemoryProposal={
  operation:"create"|"update";
  subject:string;
  statement:string;
  category:"experience"|"object"|"food"|"place";
  confidence:number;
  evidenceIds:number[];
  kind?:"semantic"|"reflective";
  contradicts?:number[];
};
export type ConsolidationResult={memories:MemoryProposal[]};

/** Use recorded outcomes as evidence. Only confirmed tool
 * outcomes can serve as evidence for factual claims about the world. */
const VERIFIED_ACTIONS=new Set([
  "EAT_OK","PICK_OK","INSPECT_OK","OBJECT_NOTE_OK",
  "TRAVEL_OK","SELL_ITEM_OK","PLANT_SEED_OK","WATER_PLOT_OK",
  "HARVEST_CROP_OK","PURCHASE_OK","PURCHASE_FAILED","TAKE_CAN_OK",
  "FILL_CAN_OK","SKETCH_STARTED","SKETCH_FINISHED","PROJECT_CREATED",
  "DISCOVERY_MARKER_PLACED","PROJECT_UPDATED","WRITE_OK","WRITE_ERROR","PURCHASE_ERROR",
  "TRAVEL_ERROR","INSPECT_ERROR","OBJECT_NOTE_ERROR",
  "DISCARD_OK","ITEM_DROPPED","ITEM_PICKED_UP","RESTED","SKETCH_DRAWN","ARTWORK_INSPECTED","WORLD_EXPANSION_QUEUED","FLOWERS_PICKED","FLOWER_SEED_PLANTED","FLOWER_DISCARDED","WILDFLOWER_PATCH_MOVED","WILDFLOWER_PATCH_CLEARED"
]);
const NON_EXPERIENTIAL=new Set(["ORACLE_ANSWER","ORACLE_ASK","ORACLE_WHISPER"]);
export function eligibleEvent(event:VerifiedEvent):boolean {
  return Number.isSafeInteger(event.id)&&event.id>0
    && event.kind==="tool"&& VERIFIED_ACTIONS.has(event.action)&&!NON_EXPERIENTIAL.has(event.action)
    && event.content.length>0;
}
export function reviewExperience(event:VerifiedEvent) {
  const meal=event.action==="EAT_OK"?readMealObservation(event.outcome_json):undefined;
  return {id:event.id,at:event.created_at,kind:event.kind,
    action:event.action==="EAT_OK"?"eat_item":event.action,
    verified:eligibleEvent(event),subject:event.subject??undefined,
    text:event.action==="EAT_OK"?(meal?describeMeal(meal):"Ate fruit. No measured fullness change recorded.") : event.content.slice(0,500),
    outcome:event.action==="EAT_OK"?meal:(event.outcome_json?JSON.parse(event.outcome_json):undefined)};
}
export function validatedProposals(raw:unknown, events:VerifiedEvent[], memories:ExistingMemory[], onRejected?:(reason:string)=>void):MemoryProposal[] {
  if(!raw||typeof raw!=="object")throw Error("Invalid consolidation response");
  const list=(raw as {memories?:unknown}).memories;
  if(!Array.isArray(list))throw Error("Invalid consolidation proposal list");
  // A journal entry can evidence Nimo's recorded reflections, but not a
  // physical outcome. The prompt distinguishes those evidential roles.
  // Never accept invented IDs or records outside the selected hour.
  const evidence=new Set(events.filter(e=>Number.isSafeInteger(e.id)&&e.id>0
    && (eligibleEvent(e)||e.kind==="thought")).map(e=>e.id));
  const byId=new Map(events.map(e=>[e.id,e]));
  const existing=new Map(memories.map(m=>[m.subject,m]));
  const used=new Set<string>();
  const valid=list.map(value=>{
    try {
    if(!value||typeof value!=="object")throw Error("Invalid memory proposal");
    const m=value as Partial<MemoryProposal>;
    if(m.operation!=="create"&&m.operation!=="update")throw Error("Invalid memory operation");
    // The LLM can mislabel an operation. Reconcile it against the existing
    // subject after validating the subject itself, instead of rejecting the
    // entire batch for an otherwise valid new or updated memory.
    const old=typeof m.subject==="string"?existing.get(m.subject):undefined;
    // Existing legacy subjects such as inventory_capacity remain updateable.
    // Brand-new memories still require a predictable namespaced key.
    if(typeof m.subject!=="string"||m.subject.length>100||m.subject.startsWith("oracle:")||
      (!old&&!/^([a-z][a-z0-9_-]*:){1,3}[a-z0-9_-]+$/.test(m.subject)))
      throw Error("Invalid memory subject");
    if(used.has(m.subject))throw Error("Duplicate subject");

    if(typeof m.statement!=="string"||m.statement.trim().length<15||m.statement.length>2000)
      throw Error("Invalid memory statement");
    if(m.statement.length>450)console.warn("Long memory retained",m.subject,m.statement.length);
    if(!["experience","object","food","place"].includes(m.category??""))
      throw Error("Invalid memory category");
    if(typeof m.confidence!=="number"||!Number.isFinite(m.confidence)||m.confidence<0.3||m.confidence>0.85)
      throw Error("Invalid memory confidence");
    if(!Array.isArray(m.evidenceIds)||m.evidenceIds.length<1||m.evidenceIds.length>12)
      throw Error("Memory "+m.subject+" must cite 1–12 journal event IDs from this hour");
    const invalid=m.evidenceIds.filter(id=>!Number.isSafeInteger(id)||!evidence.has(id));
    if(invalid.length)
      throw Error("Memory "+m.subject+" cites event IDs outside the review hour: "+invalid.join(", "));
    if(m.kind!=="semantic"&&m.kind!=="reflective"&&m.kind!==undefined)throw Error("Invalid memory kind");
    if(m.kind!=="reflective"&&!m.evidenceIds.some(id=>eligibleEvent(byId.get(id)!)))
      throw Error("Factual memory requires verified evidence");
    if(m.kind==="reflective"&&!m.evidenceIds.some(id=>byId.get(id)?.kind==="thought"))
      throw Error("Reflective memory requires a deliberate thought");
    if(m.contradicts!==undefined&&(!Array.isArray(m.contradicts)||m.contradicts.some(id=>!m.evidenceIds!.includes(id)||!eligibleEvent(byId.get(id)!))||(!old&&m.contradicts.length)))
      throw Error("Invalid contradictory evidence");
    if(old&&old.category!==m.category)throw Error("Cannot change existing memory category");
    // Oracle research and secondhand summaries of its answers belong in
    // Nimo's separate knowledge system. Do not save research-only content
    // just because it appears in the hourly event feed or a thought.
    // A mixed reflection grounded in Nimo's own actions can still qualify.
    const onlyOracle= m.evidenceIds.every(id=>{
      const e=byId.get(id)!;
      return NON_EXPERIENTIAL.has(e.action)||
        (e.kind==="thought"&&/\boracle\b/i.test(e.content));
    });
    const toolEvidence=[...new Set(m.evidenceIds)].map(id=>byId.get(id)!).filter(eligibleEvent);
    const meals=toolEvidence.filter(e=>e.action==="EAT_OK");
    let statement=m.statement;
    if(meals.length) {
      if(m.kind==="reflective")throw Error("Cite thoughts separately from measured outcomes");
      const observations=meals.map(e=>readMealObservation(e.outcome_json));
      if(observations.some(o=>!o))throw Error("Meal evidence is missing a measured outcome");
      // The model chooses whether these events are worth retaining, not what their meters did.
      statement=[...new Set(observations.map(o=>describeMeal(o!)))].join(" ");
    } else if(m.kind!=="reflective"&&toolEvidence.length&&toolEvidence.every(e=>e.action==="PICK_OK")) {
      // Picking is evidence of availability, not what eating would do.
      statement=[...new Set(toolEvidence.map(e=>e.content.replace(/^PICK OK:\s*/, "Picked ").slice(0,160)))].join(" ");
    }
    used.add(m.subject);
    return onlyOracle?null:{...m,statement,operation:old?"update":"create"} as MemoryProposal;
    } catch(error) { if(!onRejected)throw error; onRejected(String(error)); return null; }
  }).filter((m):m is MemoryProposal=>m!==null);
  // The model occasionally ignores the requested maximum even with
  // structured output. Keep only the first three eligible candidates,
  // never rejecting the batch for overproduction.
  return valid.slice(0,3);
}
