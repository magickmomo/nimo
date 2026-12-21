import type {ActionMenu} from "../action-menu";
import type {EventRow} from "../journal/events";
import {eligibleEvent} from "../memory";
import {mealOutcomeForDecision} from "./meal-outcome-context";

const nonProgress = new Set(["RESTED","INSPECT_OK","ARTWORK_INSPECTED","OBJECT_NOTE_OK"]);
const errors = /(?:_ERROR|_FAILED)$/;
const meal = /^Ate ([a-z][a-z0-9_-]*) fruit\./;

export function reflectionSpent(history:readonly EventRow[]):boolean {
  for (const event of history) {
    if(event.kind==="thought" && event.action==="THINK")return true;
    const action=event.action??"";
    if(event.kind==="tool" && action==="RETRIEVAL_OK"){
      if(!history.some(older=>older.id<event.id&&older.action===action&&older.content===event.content))return false;
      continue;
    }
    if(!eligibleEvent({...event,action})||nonProgress.has(action))continue;
    if(action==="TRAVEL_OK"&&!event.content.startsWith("TRAVEL OK: arrived"))continue;
    if(errors.test(action)&&history.some(older=>older.id<event.id&&older.action===action&&older.content===event.content))continue;
    return false;
  }
  return false;
}

type Tree={id:string;seen_fruit:string|null;last_seen_stock:number|null;last_inspected_at:string|null};
export function immediateFullnessMenu(menu:ActionMenu, trees:readonly Tree[], bagFull:boolean, history:readonly EventRow[]):ActionMenu|null {
  // This is a shortlist of real affordances, not hidden fruit-effect data.
  const harm=new Map<string,boolean>();
  for (const event of history) {
    if (event.kind!=="tool"||event.action!=="EAT_OK")continue;
    const fruit=meal.exec(event.content)?.[1];
    if (!fruit||harm.has(fruit))continue;
    const result=mealOutcomeForDecision(event.content);
    if (result.includes(" raised ")||result.includes(" lowered "))harm.set(fruit,result.includes(" lowered "));
  }
  const plausibleTrees=new Set(trees.filter(t=>t.last_inspected_at&&t.seen_fruit&&
    (t.last_seen_stock??0)>0&&!harm.get(t.seen_fruit)).map(t=>t.id));
  const travelObjectIds=(menu.travelObjectIds??[]).filter(id=>plausibleTrees.has(id));
  const pickTreeIds=menu.pickTreeIds.filter(id=>plausibleTrees.has(id));
  const heldFruit=menu.heldFruit.filter(f=>!harm.get(f));
  const hasSource=travelObjectIds.length>0||pickTreeIds.length>0;
  const tools=menu.tools.filter(name=>
    (name==="eat_item"&&(menu.edibleItems??[]).some(item=>!menu.heldFruit.includes(item as typeof heldFruit[number])||heldFruit.includes(item as typeof heldFruit[number])))||
    (name==="travel_to_object"&&travelObjectIds.length>0)||
    (name==="pick_fruit"&&!bagFull&&pickTreeIds.length>0)||
    (bagFull&&hasSource&&(name==="discard_fruit"||name==="discard_wildflower"||name==="sell_item")));
  // A shared fruit enum drives eating and discarding. When harmful fruit is
  // held, preserve it as a discard option via a separate schema field.
  return tools.length ? {...menu,tools,heldFruit,edibleItems:menu.edibleItems?.filter(item=>!menu.heldFruit.includes(item as typeof heldFruit[number])||heldFruit.includes(item as typeof heldFruit[number])),discardFruitChoices:menu.heldFruit,travelObjectIds,pickTreeIds}:null;
}
