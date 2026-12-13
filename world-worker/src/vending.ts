import {purchaseResourceBlocker} from "../../shared/world-model/interaction-resources";
import {purchaseActionOutcome,type ActionOutcome} from "./turn/action-outcome";
import type {Point} from "../../shared/world-model/world-map";
import {LIVE_GARDEN_LANDMARKS} from "../../shared/world-model/live-garden-layout";
import {VENDING_ITEMS} from "../../shared/world-model/vending-catalogue";
import {transactionGuardSql} from "./garden";
import {itemDefinition} from "../../shared/world-model/item-registry";
export {VENDING_ITEMS} from "../../shared/world-model/vending-catalogue";

/** Physical vending state, not a suggested quest or prompt reward. */
export const VENDING_MACHINE_ID=LIVE_GARDEN_LANDMARKS.VM.id;
export type VendingItemId=typeof VENDING_ITEMS[number]["id"];
// A permanent purchase receipt doubles as the equipment unlock. The join
// hits the ledger's primary key and adds no extra snapshot request.
const HELMET_RECEIPT="equipment:mining_helmet";
export function isAdjacentToVending(position:Point) {
  const machine=LIVE_GARDEN_LANDMARKS.VM;
  return Math.abs(position.x-machine.x)+Math.abs(position.y-machine.y)===1;
}
export function vendingItem(id:string){return VENDING_ITEMS.find(item=>item.id===id);}
export async function vendingSnapshot(db:D1Database) {
  const state=await db.prepare(`SELECT v.coins,v.inspected_at,t.source_key IS NOT NULL AS helmet
    FROM vending_state v LEFT JOIN garden_transactions t ON t.source_key=? WHERE v.id=1`)
    .bind(HELMET_RECEIPT).first<{coins:number;inspected_at:string|null;helmet:number}>();
  if(!state)throw Error("Vending migration is missing");
  return {machineId:VENDING_MACHINE_ID,coins:state.coins,
    inspected:state.inspected_at!==null,
    miningHelmetEquipped:!!state.helmet,
    items:state.inspected_at!==null?VENDING_ITEMS.map(item=>item.id==="mining_helmet"&&state.helmet
      ? {...item,available:false,description:"Already owned and worn."}:item):[],
  };
}
export async function inspectVending(db:D1Database) {
  await db.prepare("UPDATE vending_state SET inspected_at=COALESCE(inspected_at,strftime('%Y-%m-%dT%H:%M:%fZ','now')) WHERE id=1").run();
  const state=await vendingSnapshot(db);
  return state;
}
export async function buyMiningHelmet(db:D1Database,position:Point){
  if(!isAdjacentToVending(position))throw Error("Stand beside the machine to buy an item");
  const item={id:"mining_helmet" as const,price:itemDefinition("mining_helmet").buyPrice};
  const state=await vendingSnapshot(db);
  if(!state.inspected)throw Error("Inspect the vending machine before buying anything");
  if(state.miningHelmetEquipped)return {item,coins:state.coins,success:false,firstAttempt:false,message:"Already wearing the mining helmet. No coins deducted."};
  const b=purchaseResourceBlocker(item.id,state.coins);
  if(b)return {item,coins:state.coins,success:false,firstAttempt:false,
    outcome:{action:"buy_item",target:item.id,result:"blocked",condition:b.reason,missing:b.missing} satisfies ActionOutcome,
    message:`PURCHASE FAILED: Mining helmet costs ${item.price} coins. Balance: ${state.coins}; save ${item.price-state.coins} more.`};
  const funded="EXISTS(SELECT 1 FROM vending_state WHERE id=1 AND inspected_at IS NOT NULL AND coins>=?)";
  // Same atomic D1 batch: the unique receipt prevents a second debit, and
  // the guard rechecks funding at the point of purchase, not just in the menu.
  await db.batch([
    db.prepare(transactionGuardSql(funded)).bind(HELMET_RECEIPT,item.price,"buy_mining_helmet","Mining helmet equipped"),
    db.prepare("UPDATE vending_state SET coins=coins-? WHERE id=1").bind(item.price),
  ]);
  return {item,coins:state.coins-item.price,success:true,firstAttempt:true,
    outcome:purchaseActionOutcome(item.id,item.price,0),
    message:`Bought and put on the mining helmet for ${item.price} coins.`};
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
