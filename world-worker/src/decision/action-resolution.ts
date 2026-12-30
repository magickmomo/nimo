import {allotmentMenuTargets} from "./allotment-capabilities";
import type {ActionMenu} from "../action-menu";
import type {DecisionTool} from "../decision-schema";
import {isAllotmentSeed} from "../../../shared/world-model/allotment-crops";
import {itemDefinition} from "../../../shared/world-model/item-registry";

export type PendingActionResolution={action:"plant_seed";target:string};
export type ResolutionOption={id:string;label:string;tool:DecisionTool};
export type ResolutionOptions={question:string;options:ResolutionOption[];blocked:string|null};
export type ResolutionResult=
  | {status:"blocked";reason:string}
  | {status:"ready";tool:DecisionTool}
  | {status:"choose";pending:PendingActionResolution;question:string;options:ResolutionOption[]};

// Add new action-specific option builders here. The choice protocol stays the same.
export function resolutionOptions(pending:PendingActionResolution,menu:ActionMenu):ResolutionOptions {
  switch(pending.action){
    case "plant_seed":{
      const question="Which seed should I plant in "+pending.target+"?";
      const seeds=[...new Set(menu.gardenSeedIds??[])].filter(isAllotmentSeed);
      if(!seeds.length)return {question,options:[],blocked:"You need seeds in your bag to plant. Seed packets can be bought at the vending machine."};
      if(!menu.tools.includes("plant_seed")||!allotmentMenuTargets(menu,"plant_seed").includes(pending.target))return {question,options:[],blocked:"The selected plot is no longer empty and adjacent."};
      return {question,options:seeds.map(seed=>({id:seed,label:itemDefinition(seed).label,
        tool:{name:"plant_seed",plotId:pending.target,seed}})),
        blocked:seeds.length?null:"You need seeds in your bag to plant. Seed packets can be bought at the vending machine."};
    }
  }
}
export function resolveAction(pending:PendingActionResolution,menu:ActionMenu):ResolutionResult {
  const {question,options,blocked}=resolutionOptions(pending,menu);
  if(blocked||!options.length)return {status:"blocked",reason:blocked??"No available options remain."};
  if(options.length===1)return {status:"ready",tool:options[0].tool};
  return {status:"choose",pending,question,options};
}
export function resolveChoice(options:readonly ResolutionOption[],choice:unknown):DecisionTool|null {
  if(choice==="cancel")return null;
  const selected=options.find(option=>option.id===choice);
  if(!selected)throw Error("Choose one of the current options or cancel.");
  return selected.tool;
}
