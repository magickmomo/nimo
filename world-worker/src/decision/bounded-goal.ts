// A small goal contract. Only committed game outcomes advance it; a model
// completion assertion, project-note edit or queued action is not evidence.
export const milestones={
  rest:"RESTED", code_draft:"TERMINAL_DRAFT_SAVED",
  start_sketch:"SKETCH_STARTED", draw:"SKETCH_DRAWN", finish_sketch:"SKETCH_FINISHED", hang_art:"GALLERY_ARTWORK_HUNG",
  pick_fruit:"PICK_OK", pick_flowers:"FLOWERS_PICKED", plant_seed:"PLANT_SEED_OK",
  water_plot:"WATER_PLOT_OK", harvest:"HARVEST_CROP_OK", sell:"SELL_ITEM_OK",
} as const;
type Milestone=keyof typeof milestones;
type Tile={x:number;y:number};
export type GoalContract={outcomes:Milestone[];stopAfter:number;at:Tile|null};
export type BoundedGoal={goal:string;contract:GoalContract;evidence:number[];withoutProgress:number};
export type GoalResolution={goal:string;status:"completed"|"stalled";evidence:number[];tick:number};
export type GoalReceipt={id:number;event:string;position:Tile};

const obj=(properties:Record<string,unknown>)=>({type:"object",properties,required:Object.keys(properties),additionalProperties:false});
export const boundedGoalSchema=(allowRest=true)=>({anyOf:[{type:"null"},obj({
  outcomes:{type:"array",items:{type:"string",enum:Object.keys(milestones).filter(k=>allowRest||k!=="rest")},minItems:1,maxItems:3},
  stopAfter:{type:"integer",minimum:3,maximum:10},
  at:{anyOf:[{type:"null"},obj({x:{type:"integer"},y:{type:"integer"}})]},
})]});
export const boundedGoalField=boundedGoalSchema();
export const boundedGoalGuidance="For a new or unbounded goal, set doneWhen: ordered outcomes (1–3), stopAfter (turns without progress), and at (optional final tile, one-based; null for a Terminal draft). Keep the goal small and choose outcomes that actually finish it. Travel or note edits alone do not count. Otherwise doneWhen=null. The world closes it on proof or sets it aside on a stall.";

export function parseContract(value:unknown,allowRest=true):GoalContract|undefined {
  if(!value||typeof value!=="object")return;
  const {outcomes,stopAfter,at}=value as GoalContract;
  const coord=(n:number)=>Number.isSafeInteger(n)&&n>=1&&n<=128;
  if(!Array.isArray(outcomes)||outcomes.length<1||outcomes.length>3||
    !outcomes.every(k=>typeof k==="string"&&Object.hasOwn(milestones,k)&&(allowRest||k!=="rest"))||
    !Number.isSafeInteger(stopAfter)||stopAfter<3||stopAfter>10||
    (at!==null&&(!at||!coord(at.x)||!coord(at.y))))return;
  // A saved-draft receipt already proves use of the one Terminal. Its
  // interaction takes place adjacent to the object, never on its model tile.
  return {outcomes:[...outcomes],stopAfter,at:at===null||outcomes.at(-1)==="code_draft"?null:{x:at.x,y:at.y}};
}

// Both the actor goal and the planner finish line use the same receipt rules.
export function matchingGoalReceipt(contract:GoalContract,evidence:readonly number[],receipt?:GoalReceipt):number|undefined {
  const i=evidence.length,wanted=contract.outcomes[i];
  const at=i===contract.outcomes.length-1&&wanted!=="code_draft"?contract.at:null;
  if(wanted&&receipt&&Number.isSafeInteger(receipt.id)&&receipt.id>0&&
    !evidence.includes(receipt.id)&&receipt.event===milestones[wanted]&&
    (!at||receipt.position.x===at.x&&receipt.position.y===at.y))return receipt.id;
}

export function applyBoundedGoal(input:{
  before:string|null; proposed:string|null; abandon:boolean; contract?:GoalContract;
  prior?:BoundedGoal|null; receipt?:GoalReceipt; tick:number;
}) {
  const {before,proposed,abandon,contract,receipt,tick}=input;
  const prior=input.prior?.goal===before ? input.prior : null;
  // Same milestones and tile are considered the same goal, even if rephrased
  // or given a different allowance. Don't let paraphrasing reset the counter.
  const same=(a:GoalContract,b:GoalContract)=>a.outcomes.join(",")===b.outcomes.join(",")&&
    a.at?.x===b.at?.x&&a.at?.y===b.at?.y;
  let started=false;
  let goal=before, active:BoundedGoal|null=prior??null;
  if(abandon)return {goal:null,active:null};
  if(proposed&&contract&&(!prior || (proposed!==before&&!same(prior.contract,contract)))){
    started=true;goal=proposed;active={goal,contract,evidence:[],withoutProgress:0};
  }
  if(!active)return {goal,active};
  const matched=matchingGoalReceipt(active.contract,active.evidence,receipt);
  active=matched!==undefined
    ? {...active,evidence:[...active.evidence,matched],withoutProgress:0}
    : {...active,withoutProgress:active.withoutProgress+(started?0:1)};
  const status=active.evidence.length===active.contract.outcomes.length?"completed"
    : active.withoutProgress>=active.contract.stopAfter?"stalled":null;
  if(!status)return {goal,active};
  const resolution:GoalResolution={goal:active.goal,status,evidence:active.evidence,tick};
  return {goal:null,active:null,resolution};
}

