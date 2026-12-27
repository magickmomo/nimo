import {matchesEntityTarget,receiptRefs,pinCreatedEntity,type EntityRef} from "./entity-identity";
// A small goal contract. Only committed game outcomes advance it; a model
// completion assertion, project-note edit or queued action is not evidence.
export const milestones={
  rest:"RESTED", code_draft:"TERMINAL_DRAFT_SAVED", journal_entry:"WRITE_JOURNAL",
  start_sketch:"SKETCH_STARTED", draw:"SKETCH_DRAWN", finish_sketch:"SKETCH_FINISHED", hang_art:"GALLERY_ARTWORK_HUNG",
  pick_fruit:"PICK_OK", pick_flowers:"FLOWERS_PICKED", plant_seed:"PLANT_SEED_OK",
  water_plot:"WATER_PLOT_OK", harvest:"HARVEST_CROP_OK", sell:"SELL_ITEM_OK",
} as const;
type Milestone=keyof typeof milestones;
type Tile={x:number;y:number};
export type GoalContract={outcomes:Milestone[];stopAfter:number;at:Tile|null;targets?:(string|null)[]};
export type BoundedGoal={goal:string;contract:GoalContract;evidence:number[];withoutProgress:number};
export type GoalResolution={goal:string;status:"completed"|"stalled";evidence:number[];tick:number};
export type GoalReceipt={id:number;event:string;position:Tile;targets?:readonly string[];entities?:readonly EntityRef[];sketch?:{id:number;title?:string};journalText?:string};

const obj=(properties:Record<string,unknown>)=>({type:"object",properties,required:Object.keys(properties),additionalProperties:false});
export const boundedGoalSchema=(allowRest=true)=>({anyOf:[{type:"null"},obj({
  outcomes:{type:"array",items:{type:"string",enum:Object.keys(milestones).filter(k=>allowRest||k!=="rest")},minItems:1,maxItems:3},
  targets:{type:"array",items:{anyOf:[{type:"null"},{type:"string"}]},minItems:1,maxItems:3,description:"One per outcome: exact entity ID (item:amber, sketch:42), draft slug, new sketch title or journal phrase; null if any target fits."},
  stopAfter:{type:"integer",minimum:3,maximum:10},
  at:{anyOf:[{type:"null"},obj({x:{type:"integer"},y:{type:"integer"}})]},
})]});
export const boundedGoalField=boundedGoalSchema();
export const boundedGoalGuidance="For a new or unbounded goal, set doneWhen: ordered outcomes (1–3), matching targets (one per outcome, e.g. amber for pick_fruit; null only when any target fits), stopAfter (turns without progress), at (optional final tile; null for Terminal or journal_entry). If goalLimit.targets is null, supply the missing targets for the existing goal. For a goal to write a new journal entry, use journal_entry and null for any entry or a phrase it must contain. A saved entry proves only that writing milestone, not external actions mentioned in it. Travel and project note edits do not count. Otherwise doneWhen=null. The world closes on proof or sets aside on stall.";

export function parseContract(value:unknown,allowRest=true):GoalContract|undefined {
  if(!value||typeof value!=="object")return;
  const {outcomes,stopAfter,at,targets}=value as GoalContract;
  const coord=(n:number)=>Number.isSafeInteger(n)&&n>=1&&n<=128;
  if(!Array.isArray(outcomes)||outcomes.length<1||outcomes.length>3||
    !outcomes.every(k=>typeof k==="string"&&Object.hasOwn(milestones,k)&&(allowRest||k!=="rest"))||
    (targets!==undefined&&(!Array.isArray(targets)||targets.length!==outcomes.length||
      !targets.every(t=>t===null||typeof t==="string"&&t.trim().length>0&&t.length<=120)))||
    !Number.isSafeInteger(stopAfter)||stopAfter<3||stopAfter>10||
    (at!==null&&(!at||!coord(at.x)||!coord(at.y))))return;
  // A saved-draft receipt already proves use of the one Terminal (adjacent,
  // not on its model tile). Journal writing is location-independent.
  return {outcomes:[...outcomes],stopAfter,...(targets?{targets:targets.map(t=>t===null?null:t.trim())}:{}),at:at===null||outcomes.at(-1)==="code_draft"||outcomes.at(-1)==="journal_entry"?null:{x:at.x,y:at.y}};
}

// Both the actor goal and the planner finish line use the same receipt rules.
export function matchingGoalReceipt(contract:GoalContract,evidence:readonly number[],receipt?:GoalReceipt):number|undefined {
  const i=evidence.length,wanted=contract.outcomes[i];
  const at=i===contract.outcomes.length-1&&wanted!=="code_draft"&&wanted!=="journal_entry"?contract.at:null;
  // A legacy fruit contract never proved which fruit was wanted. Await a rebind
  // or let it stall rather than recording false completion.
  if(wanted==="pick_fruit"&&!contract.targets)return;
  const target=contract.targets?.[i];
  if(wanted&&receipt&&Number.isSafeInteger(receipt.id)&&receipt.id>0&&
    !evidence.includes(receipt.id)&&(receipt.event===milestones[wanted]||wanted==="code_draft"&&receipt.event==="WEBSITE_DRAFT_SAVED")&&
    (wanted==="journal_entry"
      ? typeof receipt.journalText==="string"&&Boolean(receipt.journalText.trim())&&(target==null||receipt.journalText.toLowerCase().includes(target.toLowerCase()))
      : target==null||matchesEntityTarget(receipt.event,target,receipt.entities??receiptRefs(receipt.event,receipt.targets??[],receipt.sketch),receipt.targets??[]))&&
    (!at||receipt.position.x===at.x&&receipt.position.y===at.y))return receipt.id;
}

export function applyBoundedGoal(input:{
  before:string|null; proposed:string|null; abandon:boolean; contract?:GoalContract;
  prior?:BoundedGoal|null; receipt?:GoalReceipt; tick:number; pauseStallClock?:boolean;
}) {
  const {before,proposed,abandon,contract,receipt,tick}=input;
  const prior=input.prior?.goal===before ? input.prior : null;
  // Same milestones and tile are considered the same goal, even if rephrased
  // or given a different allowance. Don't let paraphrasing reset the counter.
  const sameMilestones=(a:GoalContract,b:GoalContract)=>a.outcomes.join(",")===b.outcomes.join(",")&&
    a.at?.x===b.at?.x&&a.at?.y===b.at?.y;
  const same=(a:GoalContract,b:GoalContract)=>sameMilestones(a,b)&&
    a.outcomes.every((_,i)=>(a.targets?.[i]??null)===(b.targets?.[i]??null));
  let started=false;
  let goal=before, active:BoundedGoal|null=prior??null;
  if(abandon)return {goal:null,active:null};
  if(prior&&proposed===before&&contract&&!prior.contract.targets&&contract.targets&&sameMilestones(prior.contract,contract)){
    // Preserve the old deadline; do not carry forward receipts whose new target
    // was not checked when they were recorded.
    const firstUnverified=contract.targets.findIndex((target,i)=>target!==null&&i<prior.evidence.length);
    active={...prior,contract:{...prior.contract,targets:contract.targets},
      evidence:firstUnverified<0?prior.evidence:prior.evidence.slice(0,firstUnverified)};
  } else if(proposed&&contract&&(!prior || (proposed!==before&&!same(prior.contract,contract)))){
    started=true;goal=proposed;active={goal,contract,evidence:[],withoutProgress:0};
  }
  if(!active)return {goal,active};
  const matched=matchingGoalReceipt(active.contract,active.evidence,receipt);
  if(matched!==undefined){
    const sketch=receipt?.sketch;
    const {targets,outcomes}=active.contract;
    const contract=sketch?.title&&targets
      ?{...active.contract,targets:pinCreatedEntity(outcomes.map((m,j)=>({action:milestones[m],contains:targets[j]})),active.evidence.length,targets[active.evidence.length]??sketch.title,`sketch:${sketch.id}`).map(e=>e.contains)}
      :active.contract;
    active={...active,contract,evidence:[...active.evidence,matched],withoutProgress:0};
  }else if(input.pauseStallClock){
    return {goal,active};
  }else active={...active,withoutProgress:active.withoutProgress+(started?0:1)};
  const status=active.evidence.length===active.contract.outcomes.length?"completed"
    : active.withoutProgress>=active.contract.stopAfter?"stalled":null;
  if(!status)return {goal,active};
  const resolution:GoalResolution={goal:active.goal,status,evidence:active.evidence,tick};
  return {goal:null,active:null,resolution};
}

