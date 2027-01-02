import {INVENTORY_COUNT_SQL} from "./inventory-capacity";
import type {TreeSeed} from "../../shared/world-model/plant-species";
import {harvestResourceBlocker,harvestSlots,purchaseCost,purchaseResourceBlocker} from "../../shared/world-model/interaction-resources";
import {ActionBlocked,purchaseActionOutcome,type ActionOutcome} from "./turn/action-outcome";
import {ALLOTMENT_CROPS,allotmentCropForSeed,allotmentGrowthMs,allotmentLabel,type AllotmentCrop,type AllotmentProduce,type AllotmentSeed} from "../../shared/world-model/allotment-crops";
import { isBesideObject, type Point } from "../../shared/world-model/world-map";
import {itemDefinition,isSaleableItem,type SaleableItem} from "../../shared/world-model/item-registry";

import { LIVE_GARDEN_RULES } from "./world/live-garden-rules";

export const GARDEN_GROW_MS = allotmentGrowthMs("turnip");
export const INVENTORY_CAPACITY = LIVE_GARDEN_RULES.inventoryCapacity;
export type GardenKind = TreeSeed | "plant_pot" | AllotmentSeed | "watering_can" | "trowel" | AllotmentProduce;
export type GardenItem = {id:number;kind:GardenKind;water_units:number};
export type GardenPlot = {id:string;x:number;y:number;planted_at:number|null;watered_at:number|null;crop?:AllotmentCrop};
export type GardenState = {inventory:GardenItem[];plots:(GardenPlot & {ready:boolean;stage:string;growthStage:"1/3"|"2/3"|"3/3"|null})[];coins:number;capacity:number;inventoryUsed:number};
export const adjacent=(a:Point,b:Point)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y)===1;
export const nearObject=isBesideObject;
export const plotStage = (plot:GardenPlot,now:number):"empty"|"dry"|"growing"|"ready"=>
 plot.planted_at===null?"empty":plot.watered_at===null?"dry":now-plot.watered_at>=allotmentGrowthMs(plot.crop??"turnip")?"ready":"growing";
/** Three equal growing intervals after watering. A mature crop remains harvestable. */
export function plotGrowthProgress(plot:GardenPlot,now:number):"1/3"|"2/3"|"3/3"|null {
 if(plot.planted_at===null||plot.watered_at===null)return null;
 const elapsed=Math.max(0,now-plot.watered_at);
 const duration=allotmentGrowthMs(plot.crop??"turnip");
 if(elapsed<duration/3)return "1/3";
 if(elapsed<duration*2/3)return "2/3";
 return "3/3";
}
const started = (plot:GardenPlot,now:number)=>plotStage(plot,now)==="ready";
export async function gardenSnapshot(db:D1Database,now=Date.now()):Promise<GardenState>{
 const [items,plots,fruit,flowers,coins]=await Promise.all([
   db.prepare("SELECT id,kind,water_units FROM garden_inventory ORDER BY id").all<GardenItem>(),
   db.prepare("SELECT id,x,y,planted_at,watered_at,crop FROM garden_plots ORDER BY id").all<GardenPlot>(),
   db.prepare("SELECT count(*) AS n FROM world_food_inventory").first<{n:number}>(),
   db.prepare("SELECT count(*) AS n FROM wildflower_inventory").first<{n:number}>(),
   db.prepare("SELECT coins FROM vending_state WHERE id=1").first<{coins:number}>()
 ]);
 return {inventory:items.results,plots:plots.results.map(p=>({...p,ready:started(p,now),stage:plotStage(p,now),growthStage:plotGrowthProgress(p,now)})),
   coins:coins?.coins??0,capacity:INVENTORY_CAPACITY,inventoryUsed:items.results.length+(fruit?.n??0)+(flowers?.n??0)};
}

/**
 * Begin a D1 batch with an idempotency claim and recheck all preconditions
 * inside the SAME atomic batch. If invalid, the NOT NULL constraint on
 * garden_transactions.action aborts the entire batch; if replayed, its
 * source_key primary key aborts the entire batch. No cross-statement
 * changes() checks or trigger-inflated meta.changes are needed.
 */
export function transactionGuardSql(predicate:string){
 return "INSERT INTO garden_transactions(source_key,action,detail) VALUES (?,CASE WHEN ("+predicate+") THEN ? ELSE NULL END,?)";
}
function guard(db:D1Database,key:string,action:string,detail:string,predicate:string,params:(string|number)[]=[]){
 return db.prepare(transactionGuardSql(predicate)).bind(key,...params,action,detail);
}
const inventoryRoomFor=(slots:number)=>INVENTORY_COUNT_SQL+" <= "+(INVENTORY_CAPACITY-slots);
const inventoryRoom=inventoryRoomFor(1);

export async function takeCan(db:D1Database,pos:Point,key:string){
 if(!nearObject(pos,"well_001"))throw Error("Stand next to the well");
 const s=await gardenSnapshot(db);
 if(s.inventory.some(x=>x.kind==="watering_can"))throw Error("Already carrying a watering can");
 if(s.inventoryUsed>=INVENTORY_CAPACITY)throw Error("Your bag is full. Free one slot to take a watering can.");
 await db.batch([
  guard(db,key,"take_can","Collected watering can",
   "NOT EXISTS (SELECT 1 FROM garden_inventory WHERE kind='watering_can') AND "+inventoryRoom),
  db.prepare("INSERT INTO garden_inventory(kind,water_units) VALUES('watering_can',0)")
 ]);
 return "Picked up an empty watering can";
}
export async function fillCan(db:D1Database,pos:Point,key:string){
 if(!nearObject(pos,"well_001"))throw Error("Stand next to the well");
 const s=await gardenSnapshot(db),can=s.inventory.find(x=>x.kind==="watering_can");
 if(!can)throw Error("No watering can");if(can.water_units===3)throw Error("Can already full");
 await db.batch([
  guard(db,key,"fill_can","Filled watering can",
   "EXISTS(SELECT 1 FROM garden_inventory WHERE id=? AND kind='watering_can' AND water_units<3)",[can.id]),
  db.prepare("UPDATE garden_inventory SET water_units=3 WHERE id=?").bind(can.id)
 ]);
 return "Filled watering can (3 uses)";
}
export async function plantSeed(db:D1Database,pos:Point,plotId:string,key:string,requestedPacket?:AllotmentSeed){
 const packet=requestedPacket??"seed_packet";
 const plot=await db.prepare("SELECT id,x,y,planted_at,watered_at,crop FROM garden_plots WHERE id=?").bind(plotId).first<GardenPlot>();
 if(!plot||!adjacent(pos,plot))throw Error("Stand adjacent to the plot");
 if(plot.planted_at!==null)throw Error("Plot is occupied");
 const seed=await db.prepare("SELECT id FROM garden_inventory WHERE kind=? ORDER BY id LIMIT 1").bind(packet).first<{id:number}>();
 if(!seed)throw Error(requestedPacket ? "Seed packet not held: "+itemDefinition(packet).label : "You need seeds in your bag to plant.");
 const crop=allotmentCropForSeed(packet), now=Date.now();
 await db.batch([
  guard(db,key,"plant_seed",plotId,
   "EXISTS(SELECT 1 FROM garden_plots WHERE id=? AND planted_at IS NULL) AND EXISTS(SELECT 1 FROM garden_inventory WHERE id=? AND kind=?)",[plotId,seed.id,packet]),
  db.prepare("UPDATE garden_plots SET planted_at=?,watered_at=NULL,crop=? WHERE id=? AND planted_at IS NULL").bind(now,crop,plotId),
  db.prepare("DELETE FROM garden_inventory WHERE id=? AND kind=?").bind(seed.id,packet)
 ]);
 return "Planted "+itemDefinition(packet).label.toLowerCase()+" in "+plotId+"; needs water";
}
export async function waterPlot(db:D1Database,pos:Point,plotId:string,key:string){
 const plot=await db.prepare("SELECT id,x,y,planted_at,watered_at,crop FROM garden_plots WHERE id=?").bind(plotId).first<GardenPlot>();
 if(!plot||!adjacent(pos,plot))throw Error("Stand adjacent to the plot");
 if(plot.planted_at===null||plot.watered_at!==null)throw Error("Plot does not need watering");
 const can=await db.prepare("SELECT id,water_units FROM garden_inventory WHERE kind='watering_can' LIMIT 1").first<GardenItem>();
 if(!can)throw Error("You need a watering can. Collect one at the well.");
 if(can.water_units<=0)throw Error("Your watering can is empty. Refill it at the well.");
 const now=Date.now();
 await db.batch([
  guard(db,key,"water_plot",plotId,
   "EXISTS(SELECT 1 FROM garden_plots WHERE id=? AND planted_at IS NOT NULL AND watered_at IS NULL) AND EXISTS(SELECT 1 FROM garden_inventory WHERE id=? AND kind='watering_can' AND water_units>0)",[plotId,can.id]),
  db.prepare("UPDATE garden_plots SET watered_at=? WHERE id=? AND planted_at IS NOT NULL AND watered_at IS NULL").bind(now,plotId),
  db.prepare("UPDATE garden_inventory SET water_units=water_units-1 WHERE id=? AND kind='watering_can' AND water_units>0").bind(can.id)
 ]);
 const crop=plot.crop??"turnip";
 return "Watered "+plotId+"; "+allotmentLabel(crop)+" ready in "+ALLOTMENT_CROPS[crop].minutes+" minutes";
}
export async function harvestCropResult(db:D1Database,pos:Point,plotId:string,key:string){
 const plot=await db.prepare("SELECT id,x,y,planted_at,watered_at,crop FROM garden_plots WHERE id=?").bind(plotId).first<GardenPlot>();
 if(!plot||!adjacent(pos,plot))throw Error("Stand adjacent to plot");
 const crop=plot.crop??"turnip", now=Date.now();
 if(!started(plot,now))throw Error("Crop is not yet ready");
 const s=await gardenSnapshot(db);
 const blocker=harvestResourceBlocker(crop,s);
 if(blocker)throw new ActionBlocked("Bag already full. Free a slot to harvest.",
  {action:"harvest_crop",target:crop,location:plotId,result:"blocked",condition:blocker.reason,missing:blocker.missing});
 await db.batch([
  guard(db,key,"harvest_crop",plotId,
   "EXISTS(SELECT 1 FROM garden_plots WHERE id=? AND planted_at=? AND watered_at=? AND crop=? AND watered_at<=?) AND "+inventoryRoomFor(harvestSlots(crop)),
   [plotId,plot.planted_at!,plot.watered_at!,crop,now-allotmentGrowthMs(crop)]),
  db.prepare("UPDATE garden_plots SET planted_at=NULL,watered_at=NULL,crop='turnip' WHERE id=? AND planted_at=? AND watered_at=?").bind(plotId,plot.planted_at,plot.watered_at),
  db.prepare("INSERT INTO garden_inventory(kind) VALUES(?)").bind(ALLOTMENT_CROPS[crop].produce)
 ]);
 const outcome:ActionOutcome={action:"harvest_crop",target:crop,location:plotId,result:"applied",
  changes:[{metric:"items",delta:1},{metric:"bagSlotsFree",delta:-harvestSlots(crop)}],
  transitions:[{fact:"plotStage",before:"ready",after:"empty"}]};
 return {message:"Harvested one "+allotmentLabel(crop).toLowerCase()+" from "+plotId,outcome};
}
export async function harvestCrop(db:D1Database,pos:Point,plotId:string,key:string){
 return (await harvestCropResult(db,pos,plotId,key)).message;
}
export type SaleItem=SaleableItem;
export type SaleQuote = { item:SaleItem; max:number; price:number };
export async function sellItem(db:D1Database,pos:Point,item:SaleItem,key:string,quantity?:number):
 Promise<{sold:string;outcome:ActionOutcome}|{quote:SaleQuote}> {
 if(!nearObject(pos,"store_001"))throw Error("Stand next to the general store");
 if(!isSaleableItem(item))throw Error("Item is not saleable");
 const definition=itemDefinition(item);
 const price=definition.saleValue;
 if(price===null)throw Error("Item is not saleable");
 // Source table and column are fixed allowlisted values from the registry,
 // never constructed from model-supplied strings.
 const {source,sourceField}=definition;
 if(quantity!==undefined&&(!Number.isInteger(quantity)||quantity<1||quantity>INVENTORY_CAPACITY))
  throw Error("Invalid sale quantity");
 const selected=(await db.prepare("SELECT id FROM "+source+" WHERE "+sourceField+"=? ORDER BY id LIMIT ?")
  .bind(item,quantity??INVENTORY_CAPACITY).all<{id:number}>()).results;
 if(!selected.length)throw Error("Item not held");
 if(quantity===undefined&&selected.length>1)return {quote:{item,max:selected.length,price}};
 const count=quantity??1;
 if(selected.length!==count)throw Error("Not enough copies to sell");
 const ids=selected.map(row=>row.id), placeholders=ids.map(()=>"?").join(",");
 const where=sourceField+"=? AND id IN ("+placeholders+")";
 await db.batch([
  guard(db,key,"sell_item",item,
   "(SELECT COUNT(*) FROM "+source+" WHERE "+where+")=? AND EXISTS(SELECT 1 FROM vending_state WHERE id=1)",
   [item,...ids,count]),
  db.prepare("DELETE FROM "+source+" WHERE "+where).bind(item,...ids),
  db.prepare("UPDATE vending_state SET coins=coins+? WHERE id=1").bind(price*count)
 ]);
 return {sold:`Sold ${count} × ${definition.label.toLowerCase()} for ${price*count} coin(s); freed ${count} bag slot(s).`,
  outcome:{action:"sell_item",target:item,location:"store_001",result:"applied",changes:[
   {metric:"items",delta:-count},{metric:"coins",delta:price*count},{metric:"bagSlotsFree",delta:count}]}};
}
/** The general store sells a single reusable hand tool; never dispense it from vending. */
export async function buyTrowel(db:D1Database,pos:Point,key:string){
 if(!nearObject(pos,"store_001"))throw Error("Stand next to the general store");
 const garden=await gardenSnapshot(db);
 if(garden.inventory.some(i=>i.kind==="trowel"))throw Error("Already carrying a trowel");
 const cost=purchaseCost("trowel")!;
 const blocker=purchaseResourceBlocker("trowel",garden.coins,garden);
 if(blocker)throw new ActionBlocked(blocker.reason==="bag_full"?"Free one slot for the trowel.":"The trowel costs "+cost.coins+" coins.",
  {action:"buy_item",target:"trowel",location:"store_001",result:"blocked",condition:blocker.reason,missing:blocker.missing});
 await db.batch([
  guard(db,key,"buy_trowel","Garden trowel for "+cost.coins+" coins",
   "EXISTS(SELECT 1 FROM vending_state WHERE id=1 AND coins>=?) AND NOT EXISTS(SELECT 1 FROM garden_inventory WHERE kind='trowel') AND "+inventoryRoomFor(cost.slots),[cost.coins]),
  db.prepare("UPDATE vending_state SET coins=coins-? WHERE id=1").bind(cost.coins),
  db.prepare("INSERT INTO garden_inventory(kind) VALUES('trowel')")
 ]);
 return {message:"Bought a garden trowel for "+cost.coins+" coins; occupies one bag slot.",outcome:{...purchaseActionOutcome("trowel",cost.coins,cost.slots),location:"store_001"}};
}

export async function buySeedsResult(db:D1Database,pos:Point,key:string,requestedPacket?:AllotmentSeed){
 const packet=requestedPacket??"seed_packet";
 if(!nearObject(pos,"vending_001"))throw Error("Stand next to vending machine");
 const vending=await db.prepare("SELECT inspected_at,coins FROM vending_state WHERE id=1").first<{inspected_at:string|null;coins:number}>();
 if(!vending?.inspected_at)throw Error("Inspect the vending machine first");
 const {label}=itemDefinition(packet),cost=purchaseCost(packet)!;
 const b=purchaseResourceBlocker(packet,vending.coins)??purchaseResourceBlocker(packet,vending.coins,await gardenSnapshot(db));
 if(b)throw new ActionBlocked(b.reason==="insufficient_coins"?label+" cost "+cost.coins+" coins":"Inventory full",
  {action:"buy_item",target:packet,result:"blocked",condition:b.reason,missing:b.missing});
 const price=cost.coins;
 await db.batch([
  guard(db,key,"buy_seeds",label+" for "+price+" coins",
   "EXISTS(SELECT 1 FROM vending_state WHERE id=1 AND inspected_at IS NOT NULL AND coins>=?) AND "+inventoryRoomFor(cost.slots),[price]),
  db.prepare("UPDATE vending_state SET coins=coins-? WHERE id=1 AND coins>=?").bind(price,price),
  db.prepare("INSERT INTO garden_inventory(kind) VALUES(?)").bind(packet)
 ]);
 return {message:"Bought "+label.toLowerCase()+" for "+price+" coins",outcome:purchaseActionOutcome(packet,price,cost.slots)};
}

export async function buySeeds(db:D1Database,pos:Point,key:string,requestedPacket?:AllotmentSeed){
 return (await buySeedsResult(db,pos,key,requestedPacket)).message;
}
