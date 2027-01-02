import {nurseryBlocker} from "./nursery-capabilities";
import {physicalItemBlocker} from "./physical-item-capabilities";
import {allotmentMenuTargets} from "./allotment-capabilities";
import {DecisionFailure,decisionStage,firstStepDiagnostic} from "./decision-failure";
import type {ActionMenu} from "../action-menu";
import {validateDecision,type Decision,type DecisionTool} from "../decision-schema";

const targetFields={
  travel_to_object:"objectId",pick_fruit:"treeId",eat_fruit:"fruit",eat_item:"item",buy_item:"itemId",
  plant_seed:"plotId",water_plot:"plotId",harvest_crop:"plotId",sell_item:"item",
  confirm_sale:"quantity",discard_fruit:"fruit",discard_wildflower:"kind",take_can:null,fill_can:null,
  pick_flowers:"patchId",plant_wildflower_seed:"direction",
} as const;
type QueueAction=keyof typeof targetFields;
const legacyActions=(Object.keys(targetFields) as QueueAction[]).filter(name=>name!=="pick_flowers"&&name!=="plant_wildflower_seed");
const chainable=[
  "travel_to_object","pick_fruit","pick_flowers","plant_wildflower_seed","discard_fruit","discard_wildflower",
  "take_can","fill_can","plant_seed","water_plot","harvest_crop",
] as const satisfies readonly QueueAction[];
export const chainActions:ReadonlySet<string>=new Set(chainable);
export const integratedActions=[...chainable,"eat_item","buy_item","sell_item"] as const;
export const sequenceToolName="plan_actions";
const STRICT_MAX=3;
type Step={action:string;target:string;seed:string|null};
function firstChoices(menu:ActionMenu){
  const offered=new Map<string,Step>();
  const add=(action:string,ids:readonly string[]=[],seeds:readonly (string|null)[]=[null])=>{
    if(menu.tools.includes(action))for(const target of ids)for(const seed of seeds)
      offered.set(action+":"+target+(seed?":"+seed:""),{action,target,seed});
  };
  add("travel_to_object",menu.travelObjectIds);
  add("pick_fruit",menu.pickTreeIds);
  add("eat_item",menu.edibleItems);
  add("discard_fruit",menu.heldFruit);
  add("discard_wildflower",menu.heldFlowerKinds);
  add("buy_item",menu.vendingItemIds);
  add("plant_seed",allotmentMenuTargets(menu,"plant_seed"));
  add("water_plot",allotmentMenuTargets(menu,"water_plot"));
  add("harvest_crop",allotmentMenuTargets(menu,"harvest_crop"));
  add("sell_item",menu.saleItems);
  add("confirm_sale",Array.from({length:menu.saleQuote?.max??0},(_,i)=>String(i+1)));
  add("take_can",["well_001"]);
  add("fill_can",["well_001"]);
  return offered;
}
export function sequenceTool(menu:ActionMenu){
  const choices=[...firstChoices(menu).keys()];
  if(!choices.length)return null;
  return {type:"function",name:sequenceToolName,strict:true,parameters:{
    type:"object",additionalProperties:false,required:["first","next"],properties:{
      first:{type:"string",enum:choices},
      next:{type:"array",maxItems:STRICT_MAX-1,items:{type:"object",additionalProperties:false,
        required:["action","target","seed"],properties:{
          action:{type:"string",enum:legacyActions.filter(name=>name!=="eat_fruit")},target:{type:"string"},seed:{type:["string","null"]},
        }},
      },
    },
  }};
}
export const sequenceGuidance="\nOptional plan_actions: choose an offered first step; next holds 0–2 dependent steps. Use the object/tree/fruit/item/plot ID as target, quantity as text for confirm_sale, well_001 for take_can/fill_can. Seed is resolved from live inventory when planting; use null. Failure stops the plan.";

export type ActionSequence={remaining:DecisionTool[];expiresAt:number;criticalAtStart:boolean;length?:number;modelNotBefore?:number;integrated?:boolean;nextPickedFruitId?:number;travelIntent?:"keep"|"complete"};
export function actionDecision(tool:DecisionTool,goal:string|null):Decision {
  return {action:"ACT",toolCall:tool,goal,monologue:tool.name,activity:tool.name,replyIntent:null,intentDisposition:"keep"};
}
export function sequenceDecision(input:unknown,menu:ActionMenu,goal:string|null){
  const {first,next}=(input??{}) as {first?:unknown;next?:unknown};
  const initial=typeof first==="string"?firstChoices(menu).get(first):undefined;
  if(!initial)throw new DecisionFailure("plan_first_step_unavailable","First plan step is not available",
    firstStepDiagnostic("action_unavailable",typeof first==="string"?first.split(":",1)[0]:undefined));
  if(!Array.isArray(next)||next.length>=STRICT_MAX)throw new DecisionFailure("plan_length_invalid","Plan must have 1–3 steps");
  const steps=[initial,...next];
  const plan=steps.map(step=>decodeSequenceStep(step,goal,legacyActions));
  if(!canRunStep(plan[0],menu))throw new DecisionFailure("plan_first_step_unavailable","First plan step is not available",
    firstStepDiagnostic("action_unavailable",plan[0].name));
  return {...actionDecision(plan[0],goal),sequenceTail:trimRepeatedPlotSteps(plan[0],plan.slice(1))};
}

export function decodeSequenceStep(step:unknown,goal:string|null,allowed:readonly QueueAction[]){
  if(!step||typeof step!=="object"||Array.isArray(step))throw new DecisionFailure("plan_step_invalid","Invalid plan step");
  const {action,target,seed}=step as Record<string,unknown>;
  const name=allowed.find(a=>a===action);
  if(!name||typeof target!=="string"||target.length>80||!target||
    (seed!==null&&(name!=="plant_seed"||typeof seed!=="string")))throw new DecisionFailure("plan_step_invalid","Invalid plan step");
  if(name==="confirm_sale"&&!/^[1-9]$/.test(target))throw new DecisionFailure("plan_step_invalid","Invalid sale quantity");
  const field=targetFields[name];
  if(field===null&&target!=="well_001")throw new DecisionFailure("plan_step_invalid","Invalid watering can target");
  const tool={name,...(field===null?{}:{[field]:name==="confirm_sale"?Number(target):target}),...(seed===null?{}:{seed})};
  return decisionStage("plan_step_invalid",()=>validateDecision({action:"ACT",toolCall:tool,goal,monologue:name,activity:name,intentDisposition:"keep"},false).toolCall!);
}

/** A second identical plot operation in one queue cannot advance the same
 * plot. Stop the optional tail there so the next decision sees the new state. */
export function trimRepeatedPlotSteps(first:DecisionTool|null,tail:DecisionTool[]):DecisionTool[]{
  const seen=new Set<string>();
  const key=(tool:DecisionTool|null)=>{
    if(!tool||!["plant_seed","water_plot","harvest_crop"].includes(tool.name)||!("plotId" in tool))return null;
    return tool.name+":"+tool.plotId;
  };
  const initial=key(first);
  if(initial)seen.add(initial);
  const kept:DecisionTool[]=[];
  for(const step of tail){
    const id=key(step);
    if(id&&seen.has(id))break;
    if(id)seen.add(id);
    kept.push(step);
  }
  return kept;
}

export function canRunStep(tool:DecisionTool,menu:ActionMenu){
  if(tool.name==="eat_fruit")return menu.heldFruit.includes(tool.fruit);
  if(!menu.tools.includes(tool.name))return false;
  switch(tool.name){
    case "fill_pot": case "plant_pot_seed": case "water_pot": return !!menu.nursery&&!nurseryBlocker(tool.name,tool,menu.nursery);
    case "drop_item": case "pick_up_item": return !!menu.physicalItems&&!physicalItemBlocker(tool.name,tool.itemId,menu.physicalItems);
    case "travel_to_object": return !!menu.travelObjectIds?.includes(tool.objectId);
    case "pick_fruit": return menu.pickTreeIds.includes(tool.treeId);
    case "pick_flowers": return menu.flowerPatchIds.includes(tool.patchId);
    case "plant_wildflower_seed": return menu.flowerPlantDirections.includes(tool.direction);
    case "discard_wildflower": return !!menu.heldFlowerKinds?.includes(tool.kind);
    case "discard_fruit": return menu.heldFruit.includes(tool.fruit);
    case "eat_item": return !!menu.edibleItems?.includes(tool.item);
    case "buy_item": return menu.vendingItemIds.includes(tool.itemId);
    case "plant_seed": return (allotmentMenuTargets(menu,"plant_seed")).includes(tool.plotId);
    case "water_plot": return allotmentMenuTargets(menu,"water_plot").includes(tool.plotId);
    case "harvest_crop": return (allotmentMenuTargets(menu,"harvest_crop")).includes(tool.plotId);
    case "take_can":
    case "fill_can": return menu.gardenTools.includes(tool.name);
    case "confirm_sale": return !!menu.saleQuote&&tool.quantity>=1&&tool.quantity<=menu.saleQuote.max;
    case "sell_item": return menu.saleItems.includes(tool.item);
    default:return false;
  }
}
/** Don't start a dependency trip for a completed watering objective. Explicit
 * standalone refills, mixed-purpose queues and harvesting remain available. */
export function alreadyWateredQueueTarget(queue:ActionSequence,plots:readonly {id:string;stage:string}[]){
  const last=queue.remaining.at(-1);
  if(last?.name!=="water_plot")return undefined;
  const {plotId}=last;
  if(!queue.remaining.slice(0,-1).every(step=>step.name==="fill_can"||step.name==="take_can"||
    (step.name==="travel_to_object"&&(step.objectId==="well_001"||step.objectId===plotId))))return undefined;
  return plots.some(p=>p.id===plotId&&(p.stage==="growing"||p.stage==="ready"))?plotId:undefined;
}

export function canContinueSequence(queue:ActionSequence,menu:ActionMenu,now:number,critical:boolean){
  return now<=queue.expiresAt&&(!critical||queue.criticalAtStart)&&
    queue.remaining.length>0&&queue.remaining.length<STRICT_MAX&&
    (queue.travelIntent&&["ask_oracle","write_code_draft"].includes(queue.remaining[0].name)
      ?menu.tools.includes(queue.remaining[0].name):canRunStep(queue.remaining[0],menu));
}
export function beginActionSequence(tail:DecisionTool[],now:number,critical:boolean):ActionSequence {
  return {remaining:tail,length:tail.length+1,expiresAt:now+5*60_000,criticalAtStart:critical};
}
