import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
const {pickFruit}=await importTypeScript(new URL("../src/food.ts",import.meta.url));
const {pickFlowers}=await importTypeScript(new URL("../src/wildflowers.ts",import.meta.url));
const {transferPhysicalItem,groundSnapshot}=await importTypeScript(new URL("../src/physical-items.ts",import.meta.url));
const {gardenSnapshot}=await importTypeScript(new URL("../src/garden.ts",import.meta.url));
const {TREE_SPECIES,HARVEST_YIELDS,harvestSeedRoll}=await importTypeScript(new URL("../../shared/world-model/plant-species.ts",import.meta.url));
const {WORLD_OBJECTS,isWalkable}=await importTypeScript(new URL("../../shared/world-model/world-map.ts",import.meta.url));
const fixture=t=>{const f=isolatedWorld();t.after(()=>f.sqlite.close());return f;};
const adjacentTree=tree=>[{x:tree.x-1,y:tree.y},{x:tree.x+1,y:tree.y},{x:tree.x,y:tree.y-1},{x:tree.x,y:tree.y+1}].find(isWalkable);
test("tree seed roll is one in ten, flower frequency remains one in five",()=>{
 for(const [type,r] of Object.entries(HARVEST_YIELDS)){
  const rolls=Array.from({length:100},(_,i)=>(i+.5)/100);
  assert.equal(rolls.filter(v=>harvestSeedRoll(r.chance,v)).length,type==="fruit"?10:20);
 }
});
test("every existing tree yields its parent species with a controlled roll",async t=>{
 const {DB,sqlite}=fixture(t);
 for(const tree of WORLD_OBJECTS.filter(o=>o.kind==="tree")){
  const pos=adjacentTree(tree);sqlite.prepare("UPDATE world_position SET x=?,y=?").run(pos.x,pos.y);
  const {fruit}=sqlite.prepare("SELECT fruit FROM world_food_trees WHERE id=?").get(tree.id);
  sqlite.prepare("UPDATE world_food_trees SET last_seen_stock=stock,seen_fruit=fruit WHERE id=?").run(tree.id);
  const result=await pickFruit(DB,tree.id,pos,"test-"+tree.id,()=>0.05);
  assert.equal(result.bonus.kind,TREE_SPECIES[fruit].seed);
  assert.equal(result.bonus.ground,false);
  assert.equal(sqlite.prepare("SELECT content FROM events WHERE id=?").get(result.eventId).content,result.message);
  await assert.rejects(pickFruit(DB,tree.id,pos,"test-"+tree.id,()=>0.05));
  sqlite.exec("DELETE FROM world_food_inventory; DELETE FROM garden_inventory");
 }
});
test("one slot collects fruit or flower; won seed persists on accessible ground; pickup restores exact ID",async t=>{
 const {DB,sqlite}=fixture(t);
 for(let i=0;i<8;i++)sqlite.exec("INSERT INTO garden_inventory(kind) VALUES('crop')");
 const tree=WORLD_OBJECTS.find(o=>o.id==="tree_001"),pos=adjacentTree(tree);
 sqlite.prepare("UPDATE world_position SET x=?,y=?").run(pos.x,pos.y);
 sqlite.exec("UPDATE world_food_trees SET last_seen_stock=stock,seen_fruit=fruit WHERE id='tree_001'");
 const fruit=await pickFruit(DB,tree.id,pos,"fruit",()=>0.01);
 assert.equal(fruit.bonus.ground,true);assert.equal((await gardenSnapshot(DB)).inventoryUsed,9);
 assert.deepEqual((await groundSnapshot(DB))[0],{id:fruit.bonus.id,kind:"amber_tree_seed",...pos,waterUnits:0});
 assert.match(fruit.message,/on ground at/);
 await assert.rejects(pickFruit(DB,tree.id,pos,"full",()=>0));
 await assert.rejects(transferPhysicalItem(DB,pos,"pick_up_item",fruit.bonus.id,"fullpickup"),/Bag is full/);
 sqlite.exec("DELETE FROM world_food_inventory");
 await transferPhysicalItem(DB,pos,"pick_up_item",fruit.bonus.id,"collect");
 assert.ok(sqlite.prepare("SELECT id FROM garden_inventory WHERE kind='amber_tree_seed'").get());
 sqlite.exec("DELETE FROM garden_inventory WHERE kind='amber_tree_seed'; UPDATE world_position SET x=13,y=11");
 const f=await pickFlowers(DB,{x:13,y:11},"wildflowers_001","flower",()=>0.1);
 assert.equal(f.bonus.ground,true);assert.equal(f.bonus.kind,"flower_seed");assert.equal((await gardenSnapshot(DB)).inventoryUsed,9);
 assert.equal(sqlite.prepare("SELECT content FROM events WHERE id=?").get(f.eventId).content,f.message);
 await assert.rejects(pickFlowers(DB,{x:13,y:11},"wildflowers_001","flower",()=>0.1));
 assert.equal((await groundSnapshot(DB)).length,1);
});
