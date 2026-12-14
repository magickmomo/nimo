import type {ActionMenu} from "../action-menu";
import {DecisionFailure} from "./decision-failure";

// These are model-facing item keys, not persistent inventory IDs. Execution,
// journal events, and evidence keep using their existing canonical actions.
const routes=[
  ["eat","fruit","eat_fruit","fruit"],
  ["eat","food","eat_item","item"],
  ["discard","fruit","discard_fruit","fruit"],
  ["discard","flower","discard_wildflower","kind"],
] as const;

export function itemVerbName(name:string){
  return routes.find(route=>route[2]===name)?.[0]??name;
}

export function inventoryOptions(menu:ActionMenu){
  const list=(action:string,prefix:string,items:readonly string[]|undefined)=>
    menu.tools.includes(action)?(items??[]).map(item=>prefix+":"+item):[];
  return {
    eat:[...list("eat_fruit","fruit",menu.heldFruit),...list("eat_item","food",menu.edibleItems)],
    discard:[...list("discard_fruit","fruit",menu.discardFruitChoices??menu.heldFruit),
      ...list("discard_wildflower","flower",menu.heldFlowerKinds)],
  };
}

function routeFor(action:unknown,key:unknown){
  if(typeof key!=="string")return;
  const separator=key.indexOf(":");
  if(separator<1||separator===key.length-1)return;
  const route=routes.find(([verb,prefix])=>verb===action&&prefix===key.slice(0,separator));
  if(route)return {name:route[2],field:route[3],target:key.slice(separator+1)};
}

export function normalizeInventoryChoice(choice:Record<string,unknown>){
  if(choice.action!=="eat"&&choice.action!=="discard"){
    if(typeof choice.action==="string"&&itemVerbName(choice.action)!==choice.action)
      throw new DecisionFailure("plan_step_invalid","Use the offered inventory verb");
    return choice;
  }
  const {action,itemId,...rest}=choice;
  const route=routeFor(action,itemId);
  if(!route||Object.keys(rest).length)throw new DecisionFailure("plan_step_invalid","Use a listed inventory item ID");
  return {action:route.name,[route.field]:route.target};
}

export function normalizeInventoryTail(tail:unknown){
  if(!Array.isArray(tail))return tail;
  return tail.map(step=>{
    if(!step||typeof step!=="object"||Array.isArray(step))return step;
    const {action,target}=step;
    if(action!=="eat"&&action!=="discard")return itemVerbName(action)===action?step:null;
    const route=routeFor(action,target);
    // Non-fruit meals have never been queueable. Preserve that rule and let the
    // existing optional-tail fallback retain the valid immediate choice.
    return route&&route.name!=="eat_item"?{...step,action:route.name,target:route.target}:null;
  });
}
