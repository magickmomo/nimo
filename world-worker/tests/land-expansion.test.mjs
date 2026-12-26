import {test} from "node:test";
import assert from "node:assert/strict";
import {isolatedWorld} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
const land=await importTypeScript(new URL("../src/world/land.ts",import.meta.url));
const journeys=await importTypeScript(new URL("../src/journeys.ts",import.meta.url));
const garden=await importTypeScript(new URL("../src/garden.ts",import.meta.url));
const flowers=await importTypeScript(new URL("../src/wildflowers.ts",import.meta.url));
for(const direction of ["east","south"])test("atomic "+direction+" acquisition, movement and existing gardening",async()=>{
 const {DB,sqlite}=isolatedWorld();
 try{
  const start=sqlite.prepare("SELECT x,y FROM world_position").get();
  const old=await garden.gardenSnapshot(DB);
  const map=await land.readGardenMap(DB);
  const target=direction==="east"?{x:22,y:7}:{x:7,y:22};
  assert.equal(map.isWalkable(target),false);
  sqlite.exec("UPDATE vending_state SET coins=49");
  await assert.rejects(land.acquireLand(DB,direction,"failed",new Date()));
  assert.equal((await land.readLand(DB)).length,0);
  assert.equal((await garden.gardenSnapshot(DB)).coins,49);
  sqlite.exec("UPDATE vending_state SET coins=100");
  await land.acquireLand(DB,direction,"decision:1",new Date());
  assert.equal((await garden.gardenSnapshot(DB)).coins,50);
  const parcels=await land.readLand(DB);
  assert.equal(parcels.length,1);
  assert.equal((await garden.gardenSnapshot(DB)).plots.length,old.plots.length+2);
  await assert.rejects(land.acquireLand(DB,direction,"decision:1",new Date()));
  await assert.rejects(land.acquireLand(DB,direction==="east"?"south":"east","decision:2",new Date()));
  assert.equal((await garden.gardenSnapshot(DB)).coins,50);
  const expanded=await land.readGardenMap(DB);
  assert.equal(expanded.isWalkable(target),true);
  assert.equal(expanded.isWalkable({x:25,y:25}),false);
  const route=await journeys.beginJourney(DB,start,target);
  assert.ok(route.some(p=>p.x>=16||p.y>=16));
  await journeys.advanceJourney(DB,new Date(),true);
  assert.deepEqual({...sqlite.prepare("SELECT x,y FROM world_position").get()},target);
  sqlite.exec("INSERT INTO garden_inventory(kind) VALUES('seed_packet'); INSERT INTO garden_inventory(kind,water_units) VALUES('watering_can',3)");
  const plot=parcels[0].objects.find(o=>o.kind==="plot");
  assert.equal(Math.abs(plot.x-target.x)+Math.abs(plot.y-target.y),1);
  await garden.plantSeed(DB,target,plot.id,"decision:3","seed_packet");
  await garden.waterPlot(DB,target,plot.id,"decision:4");
  sqlite.prepare("UPDATE garden_plots SET watered_at=0 WHERE id=?").run(plot.id);
  await garden.harvestCrop(DB,target,plot.id,"decision:5");
  sqlite.exec("INSERT INTO wildflower_inventory(kind) VALUES('flower_seed')");
  await flowers.plantFlowerSeed(DB,target,"north","decision:6");
  assert.ok((await flowers.wildflowerSnapshot(DB)).patches.some(p=>p.x===target.x&&p.y===target.y-1));
  await journeys.beginJourney(DB,target,start);
  await journeys.advanceJourney(DB,new Date(),true);
  assert.deepEqual({...sqlite.prepare("SELECT x,y FROM world_position").get()},{...start});
 }finally{sqlite.close();}
});

test("migration retains coordinates, flowers, history and revision hooks from an existing save",async()=>{
 const {sqlite}=isolatedWorld(103);
 try{
  const {readFileSync}=await import("node:fs");
  sqlite.exec("UPDATE world_position SET x=12,y=9; INSERT INTO world_visited(x,y,visit_count) VALUES(12,9,5); INSERT INTO world_inspected(x,y,kind,description) VALUES(12,10,'rock','old observation'); INSERT INTO world_seen(x,y) VALUES(12,9)");
  const tables=["world_position","world_visited","world_inspected","world_seen","wildflower_patches","garden_plots","world_revision_history"];
  const save=()=>tables.map(table=>sqlite.prepare("SELECT * FROM "+table+" ORDER BY 1,2").all());
  const before=save();
  sqlite.exec(readFileSync(new URL("../migrations/104_garden_land.sql",import.meta.url),"utf8"));
  assert.deepEqual(save(),before);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM sqlite_master WHERE type='trigger' AND (tbl_name='world_visited' OR tbl_name='world_inspected')").get().n,6);
  sqlite.exec("INSERT INTO world_visited(x,y) VALUES(20,4)");
  assert.ok(sqlite.prepare("SELECT 1 FROM world_revision_history WHERE source_table='world_visited' AND source_key='20:4'").get());
 }finally{sqlite.close();}
});
