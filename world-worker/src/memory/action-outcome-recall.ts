import {itemDefinition,isSaleableItem} from "../../../shared/world-model/item-registry";
import type {ActionMenu} from "../action-menu";
import type {GardenState} from "../garden";
import type {ActionOutcome} from "../turn/action-outcome";

const key = (action:string,target:string,condition="")=>JSON.stringify([action,target,condition]);
const outcomeKey=(o:ActionOutcome)=>key(o.action,o.target,o.result==="blocked"?o.condition:"");
type Row={lookup_key:string;event_id:number;outcome_json:string};
type Context={
  menu:ActionMenu;
  garden:GardenState;
  fullness:number; // 0–1
};

export async function rememberActionOutcome(db:D1Database,eventId:number,outcome:ActionOutcome) {
  if(!Number.isSafeInteger(eventId)||eventId<=0)return;
  // Never overwrite good evidence with a boundary-limited measurement.
  if(outcome.result==="applied"&&outcome.changes.some(c=>c.censored))return;
  await db.prepare(`INSERT INTO action_outcomes (lookup_key,event_id,observations,outcome_json)
    VALUES (?,?,1,?)
    ON CONFLICT(lookup_key) DO UPDATE SET event_id=excluded.event_id,
      observations=action_outcomes.observations+1,outcome_json=excluded.outcome_json
    WHERE excluded.event_id>action_outcomes.event_id`)
    .bind(outcomeKey(outcome),eventId,JSON.stringify(outcome)).run();
}

function readOutcome(row:Row|undefined):ActionOutcome|undefined {
  if(!row)return undefined;
  try{return JSON.parse(row.outcome_json) as ActionOutcome;}catch{return undefined;}
}

export async function actionOutcomeFacts(db:D1Database,{menu,garden,fullness}:Context):Promise<string[]> {
  const fruits=fullness<0.40&&menu.tools.includes("eat_fruit")?menu.heldFruit:[];
  const blocked=menu.tools.includes("harvest_crop")&&garden.inventoryUsed>=garden.capacity
    ? garden.plots.filter(p=>p.ready&&menu.harvestPlotIds?.includes(p.id)).map(p=>p.crop??"turnip"):[];
  const canReachStore=menu.tools.includes("sell_item")||menu.tools.includes("confirm_sale")||
    !!menu.travelObjectIds?.includes("store_001");
  const sellable=blocked.length&&canReachStore?[...new Set([
    ...menu.heldFruit,...menu.heldFlowerKinds,...garden.inventory.map(i=>i.kind),
  ])].filter(isSaleableItem):[];
  const keys=[...new Set([
    ...fruits.map(f=>key("eat_fruit",f)),
    ...blocked.map(c=>key("harvest_crop",c,"bag_full")),
    ...sellable.map(i=>key("sell_item",i)),
  ])].slice(0,16);
  if(!keys.length)return [];
  const rows=(await db.prepare(`SELECT lookup_key,event_id,outcome_json FROM action_outcomes
    WHERE lookup_key IN (${keys.map(()=>"?").join(",")})`).bind(...keys).all<Row>()).results;
  const byKey=new Map(rows.map(r=>[r.lookup_key,r]));
  const meals=fruits.flatMap(f=>{
    const o=readOutcome(byKey.get(key("eat_fruit",f)));
    const delta=o?.result==="applied"?o.changes.find(c=>c.metric==="fullness"&&!c.censored)?.delta:undefined;
    return typeof delta==="number"&&Number.isFinite(delta)?[{fruit:f,delta}]:[];
  }).sort((a,b)=>b.delta-a.delta);
  const facts:string[]=[];
  // Surface the contrast, not a list of every option; never conceal an option.
  const contrast=meals.length>1&&meals[0].delta!==meals.at(-1)!.delta?[meals[0],meals.at(-1)!]:meals.slice(0,1);
  for(const {fruit,delta} of contrast)facts.push(`Eating ${fruit}: ${delta>0?"+":""}${delta} fullness points.`);
  const crop=blocked.find(c=>readOutcome(byKey.get(key("harvest_crop",c,"bag_full")))?.result==="blocked");
  if(crop&&facts.length<2)facts.push(`Harvesting ${crop} with a full bag yielded nothing.`);
  if(crop&&facts.length<2){
    const lastSale=sellable.flatMap(item=>{
      const row=byKey.get(key("sell_item",item)),o=readOutcome(row);
      return o?.result==="applied"&&o.changes.some(c=>c.metric==="bagSlotsFree"&&c.delta>0)&&row
        ?[{item,id:row.event_id}]:[];
    }).sort((a,b)=>b.id-a.id)[0];
    if(lastSale)facts.push(`Selling ${itemDefinition(lastSale.item).label.toLowerCase()} at the shop freed bag space.`);
  }
  return facts.slice(0,2);
}

/** Fit in space surrendered by ordinary recall, preserving the need-priority slot. */
export function replaceRecallSlots<T extends {statement:string;priorityEvidenceId?:number}>(
  memories:readonly T[],facts:readonly string[],
):{memories:readonly T[];facts:string[]} {
  const bytes=(value:string)=>new TextEncoder().encode(value).length;
  const fitted=facts.slice(0,2);
  while(fitted.length){
    const cost=bytes(JSON.stringify({observedActionHistory:fitted}));
    for(let count=1;count<=Math.min(2,memories.length);count++){
      const removable=memories.slice(-count);
      if(cost<=168&&removable.every(m=>m.priorityEvidenceId===undefined)&&
         cost+24<=removable.reduce((sum,m)=>sum+bytes(m.statement.slice(0,450)),0)){
        return {memories:memories.slice(0,-count),facts:fitted};
      }
    }
    fitted.pop();
  }
  return {memories,facts:[]};
}
