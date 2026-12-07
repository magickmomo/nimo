import type {Point} from "../../shared/world-model/world-map";
import {ALLOTMENT_CROPS} from "../../shared/world-model/allotment-crops";
import {itemDefinition} from "../../shared/world-model/item-registry";

/** Physical vending state, not a suggested quest or prompt reward. */
export const VENDING_MACHINE_ID="vending_001";
export const VENDING_ITEMS=[
  ...Object.values(ALLOTMENT_CROPS).map(({seed:id,produce,minutes})=>({
    id,label:itemDefinition(id).label,price:itemDefinition(id).buyPrice,available:true as const,
    description:`${itemDefinition(produce).label}: ${minutes} min after watering; sells for ${itemDefinition(produce).saleValue} coins.`,
  })),
  {id:"sketchpad",label:itemDefinition("sketchpad").label,price:itemDefinition("sketchpad").buyPrice,available:true,description:"A reusable sketchbook. After buying it, you can draw with pencil strokes."},
  {id:"mystery_box",label:itemDefinition("mystery_box").label,price:itemDefinition("mystery_box").buyPrice,available:false,description:"Coming soon. Contents are not yet defined; coins cannot be spent on it."},
] as const;
export type VendingItemId=typeof VENDING_ITEMS[number]["id"];
const MACHINE_POSITION:Point={x:7,y:3};
export function isAdjacentToVending(position:Point) {
  return Math.abs(position.x-MACHINE_POSITION.x)+Math.abs(position.y-MACHINE_POSITION.y)===1;
}
export function vendingItem(id:string){return VENDING_ITEMS.find(item=>item.id===id);}
export async function vendingSnapshot(db:D1Database) {
  const state=await db.prepare("SELECT coins,inspected_at FROM vending_state WHERE id=1").first<{coins:number;inspected_at:string|null}>();
  if(!state)throw Error("Vending migration is missing");
  return {machineId:VENDING_MACHINE_ID,coins:state.coins,
    inspected:state.inspected_at!==null,
    items:state.inspected_at!==null?VENDING_ITEMS:[],
  };
}
export async function inspectVending(db:D1Database) {
  await db.prepare("UPDATE vending_state SET inspected_at=COALESCE(inspected_at,strftime('%Y-%m-%dT%H:%M:%fZ','now')) WHERE id=1").run();
  const state=await vendingSnapshot(db);
  return state;
}
export async function attemptPurchase(db:D1Database,position:Point,itemId:string,sourceKey:string) {
  if(!isAdjacentToVending(position))throw Error("Stand beside the machine to buy an item");
  const item=vendingItem(itemId);
  if(!item)throw Error("Unknown vending item");
  if(item.available)throw Error("Use the seed purchase flow for available items");
  const state=await vendingSnapshot(db);
  if(!state.inspected)throw Error("Inspect the vending machine before buying anything");
  const previous=await db.prepare("SELECT id,success,message FROM vending_attempts WHERE source_key=?")
    .bind(sourceKey).first<{id:number;success:number;message:string}>();
  if(previous)return {item,coins:state.coins,success:!!previous.success,message:previous.message,firstAttempt:false};
  const count=await db.prepare("SELECT COUNT(*) AS n FROM vending_attempts WHERE item_id=?")
    .bind(itemId).first<{n:number}>();
  // Sketchpad and mystery box are intentionally not purchasable until usable.
  const message=state.coins<item.price
    ? `PURCHASE FAILED: ${item.label} costs ${item.price} coins. Current balance: ${state.coins}.`
    : `PURCHASE UNAVAILABLE: ${item.label} cannot yet be dispensed. Coins not deducted.`;
  await db.prepare("INSERT OR IGNORE INTO vending_attempts(source_key,item_id,price,coins_at_attempt,success,message) VALUES(?,?,?,?,0,?)")
    .bind(sourceKey,item.id,item.price,state.coins,message).run();
  return {item,coins:state.coins,success:false,message,firstAttempt:(count?.n??0)===0};
}
