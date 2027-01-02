import assert from "node:assert/strict";
import {test} from "node:test";
import {backup,DatabaseSync} from "node:sqlite";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {isolatedWorld,loadWorldWorker,sqliteAdapter} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
const {buyPlantPot,operateNursery,plantContainerSnapshot}=await importTypeScript(new URL("../src/plant-containers.ts",import.meta.url));
const {transferPhysicalItem,groundSnapshot}=await importTypeScript(new URL("../src/physical-items.ts",import.meta.url));
const {gardenSnapshot}=await importTypeScript(new URL("../src/garden.ts",import.meta.url));
const {pickFruit}=await importTypeScript(new URL("../src/food.ts",import.meta.url));
const {WORLD_OBJECTS,isWalkable}=await importTypeScript(new URL("../../shared/world-model/world-map.ts",import.meta.url));
const {tick}=await loadWorldWorker();
const beside=o=>[{x:o.x-1,y:o.y},{x:o.x+1,y:o.y},{x:o.x,y:o.y-1},{x:o.x,y:o.y+1}].find(isWalkable);
const shop=beside(WORLD_OBJECTS.find(o=>o.id==="store_001")),plot=beside(WORLD_OBJECTS.find(o=>o.kind==="plot"));
const setPos=(db,pos)=>db.prepare("UPDATE world_position SET x=?,y=?").run(pos.x,pos.y);
const setup=t=>{const f=isolatedWorld();t.after(()=>f.sqlite.close());f.sqlite.exec("UPDATE vending_state SET coins=10; INSERT INTO garden_inventory(kind) VALUES('trowel'); INSERT INTO garden_inventory(kind,water_units) VALUES('watering_can',3)");return f;};
for(const species of ["amber","blue","red"])test(species+" seed to sapling, exact pot persists across pickup, elapsed clock and reload",async t=>{
 const {DB,sqlite}=setup(t);
 const tree=WORLD_OBJECTS.find(o=>o.kind==="tree"&&sqlite.prepare("SELECT fruit FROM world_food_trees WHERE id=?").get(o.id)?.fruit===species);
 const treePos=beside(tree);setPos(sqlite,treePos);
 sqlite.prepare("UPDATE world_food_trees SET seen_fruit=fruit,last_seen_stock=stock WHERE id=?").run(tree.id);
 const picked=await pickFruit(DB,tree.id,treePos,"seed",()=>0.01,1000);
 setPos(sqlite,shop);
 const pot=await buyPlantPot(DB,shop,"buy");
 assert.equal((await gardenSnapshot(DB)).coins,8);
 await assert.rejects(buyPlantPot(DB,shop,"buy"));
 assert.equal((await plantContainerSnapshot(DB)).length,1);
 await assert.rejects(operateNursery(DB,shop,"fill_pot",{potId:pot.id},"no-soil",1000));
 setPos(sqlite,plot);
 await operateNursery(DB,plot,"fill_pot",{potId:pot.id},"fill",1000);
 // Drop/placement is a physical transfer, not a replacement instance.
 await transferPhysicalItem(DB,plot,"drop_item",pot.id,"place");
 await operateNursery(DB,plot,"plant_pot_seed",{potId:pot.id,seedId:picked.bonus.id},"plant",1000);
 assert.equal(sqlite.prepare("SELECT id FROM garden_inventory WHERE id=?").get(Number(picked.bonus.id.slice(2))),undefined);
 await assert.rejects(operateNursery(DB,plot,"plant_pot_seed",{potId:pot.id,seedId:picked.bonus.id},"plant",1000));
 await operateNursery(DB,plot,"water_pot",{potId:pot.id},"water",2000);
 assert.equal(sqlite.prepare("SELECT water_units FROM garden_inventory WHERE kind='watering_can'").get().water_units,2);
 await assert.rejects(operateNursery(DB,plot,"water_pot",{potId:pot.id},"water-again",3000));
 assert.equal((await plantContainerSnapshot(DB,301999))[0].stage,"growing");
 await transferPhysicalItem(DB,plot,"pick_up_item",pot.id,"retrieve");
 const before=await plantContainerSnapshot(DB,302000);
 assert.equal(before[0].stage,"sapling");assert.equal(before[0].position,null);
 assert.equal(before[0].species,species);assert.equal(before[0].seedId,picked.bonus.id);
 assert.equal(before[0].readyAt,302000);assert.equal(before[0].id,pot.id);
 await transferPhysicalItem(DB,plot,"drop_item",pot.id,"replace");
 const after=(await plantContainerSnapshot(DB,86400000))[0];
 assert.equal(after.stage,"sapling");assert.equal(after.wateredAt,2000);assert.deepEqual(after.position,plot);
 assert.equal((await groundSnapshot(DB)).find(i=>i.id===pot.id).kind,"plant_pot");
 assert.equal(sqlite.prepare("SELECT count(*) n FROM garden_plots WHERE planted_at IS NOT NULL").get().n,0);
});
test("purchase, placement and soil prerequisites reject without partial mutation",async t=>{
 const {DB,sqlite}=setup(t);setPos(sqlite,shop);
 for(let i=0;i<7;i++)sqlite.exec("INSERT INTO garden_inventory(kind) VALUES('crop')");
 await assert.rejects(buyPlantPot(DB,shop,"full"));assert.equal((await gardenSnapshot(DB)).coins,10);
 sqlite.exec("DELETE FROM garden_inventory WHERE kind='crop'");
 const pot=await buyPlantPot(DB,shop,"buy");
 sqlite.exec("DELETE FROM garden_inventory WHERE kind='trowel'");setPos(sqlite,plot);
 await assert.rejects(operateNursery(DB,plot,"fill_pot",{potId:pot.id},"no-tool",1000));
 sqlite.exec("INSERT INTO garden_inventory(kind) VALUES('trowel')");
 sqlite.prepare("INSERT INTO wildflower_patches(id,x,y,blooms,planted_at) VALUES('wildflowers_fixture',?,?,1,0)").run(plot.x,plot.y);
 await assert.rejects(transferPhysicalItem(DB,plot,"drop_item",pot.id,"occupied"),/empty walkable tile/);
 assert.equal((await plantContainerSnapshot(DB))[0].position,null);
 assert.equal((await groundSnapshot(DB)).length,0);
});
test("real actor sees only executable nursery operations and commits soil",async t=>{
 const {DB,sqlite}=setup(t);setPos(sqlite,shop);
 const pot=await buyPlantPot(DB,shop,"buy");setPos(sqlite,plot);
 const env={DB,OPENAI_API_KEY:"offline",COMPACT_CONTEXT:"true",EXACT_ACTION_SCHEMA:"true"};
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
  const req=JSON.parse(init.body),data=JSON.parse(req.input.split("\n\n")[1]);
  assert.equal(data.pots[0][0],pot.id);assert.equal(data.pots[0][1],"empty");
  return Response.json({output:[{type:"function_call",name:"fill_pot",arguments:JSON.stringify({potId:pot.id,goal:null,intentDisposition:"keep"})}]});
 });
 sqlite.exec("UPDATE world SET next_tick='2000-01-01T00:00:00.000Z'");
 const result=await tick(env,true);assert.equal(result.status,"ok");
 assert.equal((await plantContainerSnapshot(DB))[0].stage,"soil");
 assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE action='POT_SOIL_FILLED'").get().n,1);
});
test("scripted real ticks exercise purchase, harvest, soil, placement, planting and watering without additional model calls",async t=>{
 const {DB,sqlite}=setup(t);
 sqlite.exec("UPDATE world_settings SET hunger_rate=0");
 const env={DB,OPENAI_API_KEY:"offline",COMPACT_CONTEXT:"true",EXACT_ACTION_SCHEMA:"true"};
 let next,calls=0;
 t.mock.method(Math,"random",()=>0.01);
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
  calls++;
  const req=JSON.parse(init.body);
  assert.ok(req.tools.some(tool=>tool.name===next.name),"actor offered "+next.name);
  const {name,...args}=next;
  return Response.json({output:[{type:"function_call",name,arguments:JSON.stringify({...args,goal:null,intentDisposition:"keep"})}]});
 });
 async function turn(position,name,args){
  setPos(sqlite,position);next={name,...args};
  sqlite.exec("UPDATE world SET next_tick='2000-01-01T00:00:00.000Z'");
  const result=await tick(env,true);
  assert.equal(result.status,"ok",JSON.stringify(result));return result;
 }
 const tree=WORLD_OBJECTS.find(o=>o.kind==="tree");
 sqlite.prepare("UPDATE world_food_trees SET seen_fruit=fruit,last_seen_stock=stock WHERE id=?").run(tree.id);
 await turn(beside(tree),"pick_fruit",{treeId:tree.id});
 const seed=sqlite.prepare("SELECT id,kind FROM garden_inventory WHERE kind LIKE '%_tree_seed'").get();
 assert.ok(seed);
 await turn(shop,"buy_item",{itemId:"plant_pot"});
 const potId=(await plantContainerSnapshot(DB))[0].id;
 await turn(plot,"fill_pot",{potId});
 await turn(plot,"drop_item",{itemId:potId});
 await turn(plot,"plant_pot_seed",{potId,seedId:"g:"+seed.id});
 await turn(plot,"water_pot",{potId});
 const pot=(await plantContainerSnapshot(DB))[0];
 assert.equal(pot.stage,"growing");assert.equal(calls,6);
 assert.equal((await plantContainerSnapshot(DB,pot.readyAt))[0].stage,"sapling");
 assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE action='PURCHASE_OK' AND content LIKE 'Bought plant pot%'").get().n,1);
});

test("pot and growth timestamp survive an actual SQLite snapshot reopen",async t=>{
 const {DB,sqlite}=setup(t);setPos(sqlite,shop);
 const pot=await buyPlantPot(DB,shop,"buy");
 setPos(sqlite,plot);await operateNursery(DB,plot,"fill_pot",{potId:pot.id},"soil",1000);
 const seed=sqlite.prepare("INSERT INTO garden_inventory(kind) VALUES('blue_tree_seed') RETURNING id").get();
 await operateNursery(DB,plot,"plant_pot_seed",{potId:pot.id,seedId:"g:"+seed.id},"plant",1000);
 await operateNursery(DB,plot,"water_pot",{potId:pot.id},"water",2000);
 await transferPhysicalItem(DB,plot,"drop_item",pot.id,"place");
 const dir=mkdtempSync(join(tmpdir(),"nimo-pot-reopen-")),file=join(dir,"snapshot.sqlite");
 t.after(()=>rmSync(dir,{recursive:true,force:true}));await backup(sqlite,file);
 const reopened=new DatabaseSync(file);try{
   const [persisted]=await plantContainerSnapshot(sqliteAdapter(reopened),302000);
   assert.equal(persisted.id,pot.id);assert.equal(persisted.seedId,"g:"+seed.id);
   assert.equal(persisted.stage,"sapling");assert.equal(persisted.wateredAt,2000);assert.deepEqual(persisted.position,plot);
 }finally{reopened.close();}
});
