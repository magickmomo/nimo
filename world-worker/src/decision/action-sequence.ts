import type {ActionMenu} from "../action-menu";
import {validateDecision,type Decision,type DecisionTool} from "../decision-schema";

const actions=["travel_to_object","pick_fruit","eat_fruit","buy_item","plant_seed","water_plot","harvest_crop","sell_item","confirm_sale","discard_fruit","discard_wildflower","take_can","fill_can"] as const;
const targets=["objectId","treeId","fruit","itemId","plotId","plotId","plotId","item","quantity","fruit","kind",null,null] as const;
export const sequenceToolName="plan_actions";
const STRICT_MAX=3;
export const sequenceTool={type:"function",name:sequenceToolName,strict:true,parameters:{
  type:"object",additionalProperties:false,required:["steps"],properties:{steps:{
    type:"array",minItems:1,maxItems:STRICT_MAX,items:{type:"object",additionalProperties:false,
      required:["action","target","seed"],properties:{
        action:{type:"string",enum:actions},target:{type:"string"},seed:{type:["string","null"]},
      }},
  }},
}};
export const sequenceGuidance="\nOptional plan_actions: 1–3 related steps. First must be offered now; later steps are checked after earlier outcomes. target is the matching object/tree/fruit/item/plot ID; seed is the packet ID for planting, otherwise null. For confirm_sale target is the quantity as text; for take_can/fill_can target is well_001. Failure stops the plan.";

export type ActionSequence={remaining:DecisionTool[];expiresAt:number;criticalAtStart:boolean};
export function actionDecision(tool:DecisionTool,goal:string|null):Decision {
  return {action:"ACT",toolCall:tool,goal,monologue:tool.name,activity:tool.name,replyIntent:null,intentDisposition:"keep"};
}
export function sequenceDecision(input:unknown,menu:ActionMenu,goal:string|null){
  const steps=(input as {steps?:unknown}|null)?.steps;
  if(!Array.isArray(steps)||steps.length<1||steps.length>STRICT_MAX)throw Error("Plan must have 1–3 steps");
  const plan=steps.map((step:unknown)=>{
    if(!step||typeof step!=="object"||Array.isArray(step))throw Error("Invalid plan step");
    const {action,target,seed}=step as Record<string,unknown>;
    const i=actions.findIndex(a=>a===action);
    if(i<0||typeof target!=="string"||target.length>80||!target||
      (seed!==null&&(action!=="plant_seed"||typeof seed!=="string")))throw Error("Invalid plan step");
    const name=actions[i];
    if(name==="confirm_sale"&&!/^[1-9]$/.test(target))throw Error("Invalid sale quantity");
    const field=targets[i];
    if(field===null&&target!=="well_001")throw Error("Invalid watering can target");
    const tool={name,...(field===null?{}:{[field]:name==="confirm_sale"?Number(target):target}),...(seed===null?{}:{seed})};
    return validateDecision({action:"ACT",toolCall:tool,goal,monologue:name,activity:name,intentDisposition:"keep"},false).toolCall!;
  });
  if(!canRunStep(plan[0],menu))throw Error("First plan step is not available");
  return {...actionDecision(plan[0],goal),sequenceTail:plan.slice(1)};
}

export function canRunStep(tool:DecisionTool,menu:ActionMenu){
  if(!menu.tools.includes(tool.name))return false;
  switch(tool.name){
    case "travel_to_object": return !!menu.travelObjectIds?.includes(tool.objectId);
    case "pick_fruit": return menu.pickTreeIds.includes(tool.treeId);
    case "discard_wildflower": return !!menu.heldFlowerKinds?.includes(tool.kind);
    case "discard_fruit":
    case "eat_fruit": return menu.heldFruit.includes(tool.fruit);
    case "buy_item": return menu.vendingItemIds.includes(tool.itemId);
    case "plant_seed": return menu.gardenPlotIds.includes(tool.plotId)&&
      (tool.seed ? !!menu.gardenSeedIds?.includes(tool.seed) : !menu.gardenSeedIds?.length);
    case "water_plot": return !!menu.waterPlotIds?.includes(tool.plotId);
    case "harvest_crop": return menu.gardenPlotIds.includes(tool.plotId);
    case "take_can":
    case "fill_can": return menu.gardenTools.includes(tool.name);
    case "confirm_sale": return !!menu.saleQuote&&tool.quantity>=1&&tool.quantity<=menu.saleQuote.max;
    case "sell_item": return menu.saleItems.includes(tool.item);
    default:return false;
  }
}
export function canContinueSequence(queue:ActionSequence,menu:ActionMenu,now:number,critical:boolean){
  return now<=queue.expiresAt&&(!critical||queue.criticalAtStart)&&
    queue.remaining.length>0&&queue.remaining.length<STRICT_MAX&&canRunStep(queue.remaining[0],menu);
}
export function beginActionSequence(tail:DecisionTool[],now:number,critical:boolean):ActionSequence {
  return {remaining:tail,expiresAt:now+5*60_000,criticalAtStart:critical};
}
