import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {isolatedWorld} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";

const from=(p)=>importTypeScript(new URL(p,import.meta.url));
const garden=await from("../src/garden.ts");
const world=await from("../../shared/world-model/world-map.ts");
const position=await from("../src/world/position.ts");
const journeys=await from("../src/journeys.ts");
const migration=readFileSync(new URL("../migrations/047_allotment_square.sql",import.meta.url),"utf8");
const plots=db=>db.prepare("SELECT id,x,y,planted_at,watered_at,crop FROM garden_plots ORDER BY id").all().map(p=>({...p}));

test("four live plot rows match the map and their outside edges are reachable",t=>{
 const {sqlite}=isolatedWorld(); t.after(()=>sqlite.close());
 const beds=world.WORLD_OBJECTS.filter(o=>o.kind==="plot");
 assert.deepEqual(beds.map(({x,y})=>[x,y]),[[10,10],[11,10],[10,11],[11,11]]);
 assert.deepEqual(plots(sqlite).map(({id,x,y})=>({id,x,y,kind:"plot"})),beds);
 for(const bed of beds){
  const edge={x:bed.x,y:bed.y===10?9:12};
  assert.equal(world.isWalkable(bed),false);
  assert.equal(world.isBesideObject(edge,bed.id),true);
  assert.ok(world.shortestPath(world.START_POSITION,edge));
 }
});

test("migration preserves existing crops, respects flowers, and does not reset the fourth plot on redeploy",t=>{
 const {sqlite}=isolatedWorld(); t.after(()=>sqlite.close());
 sqlite.exec("DELETE FROM garden_plots WHERE id='plot_004'; UPDATE garden_plots SET x=12,y=10,planted_at=123,watered_at=456,crop='carrot' WHERE id='plot_003'");
 const before=plots(sqlite);
 sqlite.exec("INSERT INTO wildflower_patches(id,x,y,blooms,planted_at) VALUES('fixture',11,11,3,0)");
 sqlite.exec(migration);
 assert.deepEqual(plots(sqlite),before);
 sqlite.exec("DELETE FROM wildflower_patches WHERE id='fixture'");
 sqlite.exec(migration);
 assert.deepEqual(plots(sqlite),[before[0],before[1],{...before[2],x:10,y:11},{id:"plot_004",x:11,y:11,planted_at:null,watered_at:null,crop:"turnip"}]);
 sqlite.exec("UPDATE garden_plots SET planted_at=789,crop='tomato' WHERE id='plot_004'");
 const after=plots(sqlite);
 sqlite.exec(migration);
 assert.deepEqual(plots(sqlite),after);
});

test("Nimo can plant, water, and harvest the fourth bed only from an adjacent tile",async t=>{
 const {DB,sqlite}=isolatedWorld(); t.after(()=>sqlite.close());
 const id="plot_004", edge={x:11,y:12};
 sqlite.exec("INSERT INTO garden_inventory(kind,water_units) VALUES('seed_packet',0),('watering_can',1)");
 await assert.rejects(garden.plantSeed(DB,{x:12,y:12},id,"far"),/adjacent/);
 await garden.plantSeed(DB,edge,id,"plant");
 assert.equal((await garden.gardenSnapshot(DB)).plots.find(p=>p.id===id).stage,"dry");
 await garden.waterPlot(DB,edge,id,"water");
 sqlite.prepare("UPDATE garden_plots SET watered_at=? WHERE id=?").run(Date.now()-garden.GARDEN_GROW_MS-1000,id);
 await garden.harvestCrop(DB,edge,id,"harvest");
 const s=await garden.gardenSnapshot(DB);
 assert.equal(s.plots.find(p=>p.id===id).stage,"empty");
 assert.deepEqual(s.inventory.map(i=>i.kind),["watering_can","crop"]);
});

test("saved routes and positions crossing the new allotment are safely repaired",async t=>{
 const {DB,sqlite}=isolatedWorld(); t.after(()=>sqlite.close());
 const occupied={x:10,y:11}, plan=[{x:9,y:11},occupied,{x:10,y:12}];
 sqlite.prepare("UPDATE world_journey SET status='travelling',path=?,step_index=1").run(JSON.stringify(plan));
 sqlite.exec("UPDATE world_position SET x=10,y=11");
 assert.equal((await journeys.advanceJourney(DB)).status,"idle");
 const safe=await position.getWalkablePosition(DB);
 assert.equal(world.isWalkable(safe),true);
 assert.equal(Math.abs(safe.x-occupied.x)+Math.abs(safe.y-occupied.y),1);
 assert.deepEqual({...await position.getPosition(DB)},safe);
});
