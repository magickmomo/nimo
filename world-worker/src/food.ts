import {harvestBlocker,type HarvestTarget} from "./decision/harvest-capabilities";
import {TREE_SPECIES,HARVEST_YIELDS,harvestSeedRoll} from "../../shared/world-model/plant-species";
import {harvestBonus,bonusMessage} from "./harvest-yields";
import {INVENTORY_COUNT_SQL,inventoryUsed} from "./inventory-capacity";
import {transactionGuardSql} from "./garden";
/** World 001 food: persistent, experimentally testable fruit mechanics.
 * Hidden effects never appear in the agent's observations until learned by eating.
 * Real seconds are used in the original world; lab 008 uses simulated seconds.
 */
import {isItemKind,itemDefinition,type ItemKind} from "../../shared/world-model/item-registry";
import { clamp } from "../../shared/world-model/world";
import { WORLD_OBJECTS, type Point } from "../../shared/world-model/world-map";

import { LIVE_GARDEN_RULES, type Fruit } from "./world/live-garden-rules";
export type { Fruit } from "./world/live-garden-rules";
export type FoodTree = { id:string; fruit:Fruit; stock:number; capacity:number; regrow_at:number|null; seen_fruit:Fruit|null; last_seen_stock:number|null; last_inspected_at:string|null };
export type FoodInventoryItem = { id:number; fruit:Fruit; picked_at:string };
const EFFECTS = LIVE_GARDEN_RULES.fruit.hungerDelta;
export const MAX_INVENTORY = LIVE_GARDEN_RULES.inventoryCapacity;
export const DEFAULT_HUNGER_RATE = LIVE_GARDEN_RULES.hungerPointsPerSecond;
// Existing D1 rows remain authoritative for a tree’s actual fruit and current stock.
export const FOOD_TREES: Readonly<Record<string,Fruit>> = LIVE_GARDEN_RULES.fruit.trees;
function jitter(id:string,at:number) {
  let n=(at|0) ^ [...id].reduce<number>((acc,c)=>Math.imul(acc,31)+c.charCodeAt(0)|0,LIVE_GARDEN_RULES.fruit.regrowth.seed);
  n^=n>>>16;n=Math.imul(n,2246822507);n^=n>>>13;
  return (n>>>0)%LIVE_GARDEN_RULES.fruit.regrowth.spreadSeconds;
}
const nextRegrow=(id:string,now:number)=>now+LIVE_GARDEN_RULES.fruit.regrowth.minSeconds*1000+jitter(id,now)*1000;
const round=(n:number)=>Math.round(n*100)/100;
export function validHungerRate(rate:unknown):rate is number {
  return typeof rate==="number" && Number.isFinite(rate) && rate>=0 && rate<=2.5 &&
    (Math.abs(rate-DEFAULT_HUNGER_RATE)<1e-9 || Math.abs(rate*10-Math.round(rate*10))<1e-7);
}
export async function hungerRate(db:D1Database):Promise<number> {
  const row=await db.prepare("SELECT hunger_rate FROM world_settings WHERE id=1")
    .first<{hunger_rate:number}>();
  return row?.hunger_rate ?? DEFAULT_HUNGER_RATE;
}
export async function setHungerRate(db:D1Database,rate:number) {
  if(!validHungerRate(rate))throw Error("Fullness decay rate must be 1% per minute or 0–2.5 percentage points per second in steps of 0.1");
  await db.prepare("UPDATE world_settings SET hunger_rate=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=1")
    .bind(rate).run();
}
// Regenerate one fruit at a time and refill to capacity. The schedule is not
// observable until the agent revisits a tree.
export async function refreshFood(db:D1Database,now=Date.now()) {
  const rows=await db.prepare("SELECT id,fruit,stock,capacity,regrow_at,seen_fruit,last_seen_stock,last_inspected_at FROM world_food_trees")
    .all<FoodTree>();
  for(const tree of rows.results) {
    let stock=tree.stock, at=tree.regrow_at;
    while(at!==null && at<=now && stock<tree.capacity) {
      stock++;
      at=stock===tree.capacity?null:nextRegrow(tree.id,at);
    }
    if(stock!==tree.stock || at!==tree.regrow_at)
      await db.prepare("UPDATE world_food_trees SET stock=?,regrow_at=? WHERE id=?").bind(stock,at,tree.id).run();
  }
}
export async function foodView(db:D1Database) {
  const [trees,inventory]=await Promise.all([
    db.prepare("SELECT id,seen_fruit,last_seen_stock,last_inspected_at FROM world_food_trees ORDER BY id").all<Pick<FoodTree,"id"|"seen_fruit"|"last_seen_stock"|"last_inspected_at">>(),
    db.prepare("SELECT id,fruit,picked_at FROM world_food_inventory ORDER BY id").all<FoodInventoryItem>(),
  ]);
  return {trees:trees.results,inventory:inventory.results,capacity:MAX_INVENTORY};
}
export async function inspectFruit(db:D1Database,treeId:string) {
  if(!(treeId in FOOD_TREES))throw Error("This object does not grow fruit");
  await refreshFood(db);
  const row=await db.prepare("SELECT id,fruit,stock FROM world_food_trees WHERE id=?")
    .bind(treeId).first<Pick<FoodTree,"id"|"fruit"|"stock">>();
  if(!row)throw Error("Fruit tree is not initialized");
  const time=new Date().toISOString();
  await db.prepare("UPDATE world_food_trees SET seen_fruit=?,last_seen_stock=?,last_inspected_at=? WHERE id=?")
    .bind(row.fruit,row.stock,time,treeId).run();
  return {fruit:row.fruit,stock:row.stock};
}
export async function pickFruit(db:D1Database,treeId:string,pos:Point,key:string,random=Math.random,now=Date.now()) {
 const tree=WORLD_OBJECTS.find(o=>o.id===treeId && o.kind==="tree");
 if(!tree || Math.abs(tree.x-pos.x)+Math.abs(tree.y-pos.y)!==1)
   throw Error("Stand adjacent to the tree to pick fruit");
 await refreshFood(db,now);
 const row=await db.prepare("SELECT id,fruit,stock,last_seen_stock,regrow_at FROM world_food_trees WHERE id=?")
   .bind(treeId).first<Pick<FoodTree,"id"|"fruit"|"stock"|"last_seen_stock"|"regrow_at">>();
 if(!row || row.last_seen_stock===null || row.last_seen_stock<=0)throw Error("Inspect the tree and observe available fruit before picking");
 if(row.stock<=0)throw Error("Tree is empty; inspect it again");
 const target:HarvestTarget={id:treeId,kind:"fruit",x:tree.x,y:tree.y,stock:row.stock};
 const blocker=harvestBlocker("pick_fruit",target,{position:pos,targets:[target],freeSlots:MAX_INVENTORY-await inventoryUsed(db)});
 if(blocker)throw Error(blocker.startsWith("Bag full")?"Your bag is full. Free one slot to pick fruit.":blocker);
 const seed=harvestSeedRoll(HARVEST_YIELDS.fruit.chance,random())?harvestBonus(db,TREE_SPECIES[row.fruit].seed,pos,key):null;
 const base=`PICK OK: ${row.fruit} from ${treeId} (inventory capacity 9).`+(seed?"":" No seed this time.");
 const guard=transactionGuardSql("EXISTS(SELECT 1 FROM world_food_trees WHERE id=? AND fruit=? AND stock>0 AND last_seen_stock>0) AND "+INVENTORY_COUNT_SQL+"<? AND EXISTS(SELECT 1 FROM world_position WHERE x=? AND y=?)");
 const results=await db.batch([
   db.prepare(guard).bind(key,treeId,row.fruit,MAX_INVENTORY,pos.x,pos.y,"pick_fruit",base),
   db.prepare("INSERT INTO world_food_inventory(fruit) VALUES(?)").bind(row.fruit),
   db.prepare("UPDATE world_food_trees SET stock=stock-1,last_seen_stock=stock-1,regrow_at=COALESCE(regrow_at,?) WHERE id=?").bind(nextRegrow(treeId,now),treeId),
   ...(seed?.statements??[]),
   db.prepare("INSERT INTO events(kind,action,content) SELECT 'tool','PICK_OK',detail FROM garden_transactions WHERE source_key=?").bind(key)
 ]);
 const bonus=seed?.result(results.slice(3,7));
 return {fruit:row.fruit,treeId,inventoryId:results[1].meta.last_row_id??null,bonus,message:base+(bonus?bonusMessage(bonus):""),eventId:results.at(-1)!.meta.last_row_id!};
}
// Food effects stay in the engine. The menu exposes only available IDs.
export type EdibleItem=Fruit|AdditionalFood;
export const isFruit=(item:string):item is Fruit=>Object.hasOwn(EFFECTS,item);
export type AdditionalFood=Exclude<ItemKind,Fruit>;
export function isConsumable(item:unknown):item is EdibleItem {
  if(typeof item!=="string"||!isItemKind(item))return false;
  if(isFruit(item))return true;
  const {source}=itemDefinition(item);
  return (source==="garden_inventory"||source==="wildflower_inventory")&&
    Object.hasOwn(LIVE_GARDEN_RULES.consumables,item)&&
    Number.isFinite(LIVE_GARDEN_RULES.consumables[item as AdditionalFood]);
}

function measuredMeal(hunger:number,delta:number,rate:number){
  const before=round(clamp(hunger)*100),after=round(Math.max(0,Math.min(100,before+delta)));
  return {before,after,rate,effectObserved:round(after-before),hunger:after/100,censored:after===0||after===100};
}

export async function eatItem(db:D1Database,item:EdibleItem,hunger:number,rate:number,inventoryId?:number){
  if(!isConsumable(item))throw Error("Item is not edible");
  if(isFruit(item))return eatFruit(db,item,hunger,rate,inventoryId);
  const delta=LIVE_GARDEN_RULES.consumables[item]!;
  // Only registry-owned table names enter SQL. The item is always a bound value.
  const table=itemDefinition(item).source;
  const eaten=await db.prepare(`DELETE FROM ${table} WHERE kind=? AND id=(
    SELECT id FROM ${table} WHERE kind=? ORDER BY id LIMIT 1) RETURNING id`)
    .bind(item,item).first<{id:number}>();
  if(!eaten)throw Error("Food not in inventory");
  return measuredMeal(hunger,delta,rate);
}

export async function eatFruit(db:D1Database,fruit:Fruit,hunger:number,rate:number,inventoryId?:number) {
  const item=inventoryId===undefined
    ? await db.prepare("SELECT id FROM world_food_inventory WHERE fruit=? ORDER BY id LIMIT 1").bind(fruit).first<{id:number}>()
    : await db.prepare("SELECT id FROM world_food_inventory WHERE fruit=? AND id=?").bind(fruit,inventoryId).first<{id:number}>();
  if(!item)throw Error("Fruit not in inventory");
  // D1 meta.changes can include revision-history trigger writes. Verify the deleted row itself.
  const consumed=await db.prepare("DELETE FROM world_food_inventory WHERE id=? AND fruit=? RETURNING id").bind(item.id,fruit).first<{id:number}>();
  if(consumed?.id!==item.id)throw Error("Fruit is no longer in inventory");
  return {fruit,...measuredMeal(hunger,EFFECTS[fruit],rate)};
}
export async function discardFruit(db:D1Database,fruit:Fruit) {
  const item=await db.prepare("SELECT id FROM world_food_inventory WHERE fruit=? ORDER BY id LIMIT 1")
    .bind(fruit).first<{id:number}>();
  if(!item)throw Error("Fruit not in inventory");
  const removed=await db.prepare("DELETE FROM world_food_inventory WHERE id=? AND fruit=?").bind(item.id,fruit).run();
  if(removed.meta.changes!==1)throw Error("Fruit not in inventory");
  return {fruit};
}
