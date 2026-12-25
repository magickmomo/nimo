import {itemDefinition,SALEABLE_ITEMS} from "../../../shared/world-model/item-registry";
import {objectAt,withinOracleInteractionArea,type WorldObject} from "../../../shared/world-model/world-map";
import {isAllotmentSeed} from "../../../shared/world-model/allotment-crops";
import {getBudgetPause,type Snapshot} from "./world-snapshot";

export const worldEditingEnabled=(data:Snapshot)=>data.world?.state?.tools?.includes("edit_wildflower_patch")===true;
export function trowelShelf(data:Snapshot){
  if(!worldEditingEnabled(data))return null;
  const item=itemDefinition("trowel");
  return {label:item.label,price:item.buyPrice,owned:!!data.garden?.inventory.some(i=>i.kind==="trowel")};
}
export function saleShelf(data:Snapshot){
  const bag=[...(data.food?.inventory??[]).map(i=>i.fruit),...(data.garden?.inventory??[]).map(i=>i.kind),
    ...(data.wildflowers?.inventory??[]).map(i=>i.kind)];
  return SALEABLE_ITEMS.map(id=>({id,label:itemDefinition(id).label,price:itemDefinition(id).saleValue,
    count:bag.filter(kind=>kind===id).length}));
}

/** Snapshot-based view of public world rules; never claim to expose a private model turn. */
export function objectOptions(data:Snapshot,object:WorldObject){
  const position=data.position;
  const near=!!position&&[{x:1,y:0},{x:-1,y:0},{x:0,y:1},{x:0,y:-1}].some(({x,y})=>
    objectAt({x:position.x+x,y:position.y+y})?.id===object.id);
  const place=!position?"Position unknown":!near?"Needs to stand beside it":null;
  const {pause,pauseLabel}=getBudgetPause(data.world.state);
  const unavailable=data.offline?"Snapshot offline":data.scheduledAsleep?"Nimo is asleep":
    data.autonomousEnabled===false?"Nimo is paused":pause?pauseLabel:null;
  const room=data.garden?data.garden.capacity-data.garden.inventoryUsed:undefined;
  const can=data.garden?.inventory.find(i=>i.kind==="watering_can");
  const title=(action:string,reason:string|null)=>({action,reason:unavailable??reason});
  const inspect=title("Inspect",place);
  switch(object.kind){
    case "tree":{
      const last=data.food?.trees.find(t=>t.id===object.id);
      return [title("Pick fruit",place??(!last?.last_seen_stock?"Needs to observe available fruit":
        room===0?"Can try · bag full":null)),inspect];
    }
    case "machine":
      return [title("Buy item",place??(!data.vending?.inspected?"Needs to inspect the machine":null)),inspect];
    case "store":{
      const trowel=trowelShelf(data);
      return [...(trowel?[title("Buy garden trowel",place??(trowel.owned?"Already owned":room===0?"Bag full":(data.garden?.coins??0)<trowel.price?"Not enough coins":null))]:[]),title("Sell item",place??(!saleShelf(data).some(i=>i.count)?"Nothing saleable in the bag":null)),inspect];
    }
    case "well":
      return [can?title("Refill can",place??(can.water_units>=3?"Can already full":null)):
        title("Take watering can",place??(room===0?"Can try · bag full":null)),inspect];
    case "plot":{
      const plot=data.garden?.plots.find(p=>p.id===object.id);
      if(plot?.ready)return [title("Harvest",place??(room===0?"Can try · bag full":null)),inspect];
      if(plot?.stage==="dry")return [title("Water plot",place??(!can?"Can try · needs a watering can":
        can.water_units===0?"Can try · can empty":null)),inspect];
      if(plot?.stage==="empty")return [title("Plant seed",place??(!data.garden?.inventory.some(i=>isAllotmentSeed(i.kind))?
        "Can try · no seeds in the bag":null)),inspect];
      return [inspect];
    }
    case "terminal":return [title("Write a code draft",place??(!data.terminal?.enabled?"Private writer not connected":data.terminal.savedToday?"Already saved a draft today":data.terminal.usedToday?"Can try again tomorrow":null)),inspect];
    case "garden_nook":return [title("Rest",place),inspect];
    case "oracle":return [title("Ask the Oracle",position&&withinOracleInteractionArea(position)?
      "Subject to Oracle availability":"Needs to come closer"),inspect];
    default:return [inspect];
  }
}
