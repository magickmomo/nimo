import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
const {buyTrowel,gardenSnapshot,waterPlot}=await importTypeScript(new URL("../src/garden.ts",import.meta.url));
const {editWildflowerPatch,plantFlowerSeed,wildflowerSnapshot,pickFlowers,plantableDirections}=await importTypeScript(new URL("../src/wildflowers.ts",import.meta.url));
const {publicWorldSnapshot}=await importTypeScript(new URL("../src/world/public-snapshot.ts",import.meta.url));
const {tick}=await loadWorldWorker();
const {matchesCompletionEvent}=await import("../scripts/hourly-pursuit.mjs");
const {isWalkable}=await importTypeScript(new URL("../../shared/world-model/world-map.ts",import.meta.url));
const shop={x:10,y:4},source={x:13,y:11};
const patchId="wildflowers_001";
const fixture=t=>{const f=isolatedWorld();t.after(()=>f.sqlite.close());return f;};
const cap=db=>{
 let n=5;
 for(let x=0;x<16&&n<12;x++)if(isWalkable({x,y:0})){
  db.prepare("INSERT INTO wildflower_patches(id,x,y,blooms,planted_at) VALUES(?,?,0,3,0)").run("wildflowers_fixture_"+n,x);n++;
 }
 assert.equal(db.prepare("SELECT count(*) n FROM wildflower_patches").get().n,12);
};
const patch=(db,id=patchId)=>db.prepare("SELECT * FROM wildflower_patches WHERE id=?").get(id);
const coins=db=>db.prepare("SELECT coins FROM vending_state").get().coins;

test("migration preserves held supplies, watering units and autoincrement history",t=>{
 const {sqlite}=fixture(t);
 // Re-create pre-migration inventory shape for this migration-only assertion.
 sqlite.exec("ALTER TABLE garden_inventory RENAME TO migrated; CREATE TABLE garden_inventory(id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL CHECK(kind IN ('watering_can','tomato')),water_units INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL); DROP TABLE migrated; INSERT INTO garden_inventory VALUES(7,'watering_can',2,'old'); INSERT INTO garden_inventory VALUES(32,'tomato',0,'old'); DELETE FROM garden_inventory WHERE id=32;");
 sqlite.exec(readFileSync(new URL("../migrations/103_garden_trowel.sql",import.meta.url),"utf8"));
 assert.deepEqual({...sqlite.prepare("SELECT * FROM garden_inventory").get()},{id:7,kind:"watering_can",water_units:2,created_at:"old"});
 sqlite.exec("INSERT INTO garden_inventory(kind) VALUES('trowel')");
 assert.equal(sqlite.prepare("SELECT id FROM garden_inventory WHERE kind='trowel'").get().id,33);
});

test("shop purchase uses one shared slot and debits five coins exactly once",async t=>{
 const {DB,sqlite}=fixture(t);
 sqlite.exec("UPDATE vending_state SET coins=4");
 await assert.rejects(buyTrowel(DB,shop,"poor"),/costs 5/);
 assert.equal(coins(sqlite),4);
 sqlite.exec("UPDATE vending_state SET coins=10");
 await assert.rejects(buyTrowel(DB,source,"wrong-place"),/general store/);
 for(let i=0;i<9;i++)sqlite.exec("INSERT INTO wildflower_inventory(kind) VALUES('wildflower')");
 await assert.rejects(buyTrowel(DB,shop,"full"),/Free one slot/);
 sqlite.exec("DELETE FROM wildflower_inventory WHERE id=(SELECT min(id) FROM wildflower_inventory)");
 const result=await buyTrowel(DB,shop,"purchase");
 assert.match(result.message,/garden trowel/);
 assert.equal(coins(sqlite),5);
 assert.equal((await gardenSnapshot(DB)).inventoryUsed,9);
 await assert.rejects(buyTrowel(DB,shop,"duplicate"),/Already carrying/);
 assert.equal(coins(sqlite),5);
 assert.equal(sqlite.prepare("SELECT count(*) n FROM garden_inventory WHERE kind='trowel'").get().n,1);
});

test("full garden: move preserves identity and growth; clear preserves history and permits new identity",async t=>{
 const {DB,sqlite}=fixture(t);cap(sqlite);
 sqlite.exec("INSERT INTO wildflower_inventory(kind) VALUES('flower_seed'); UPDATE wildflower_patches SET blooms=1,regrow_at=9999999999999,planted_at=123 WHERE id='wildflowers_001'");
 const original={...patch(sqlite)};
 await assert.rejects(editWildflowerPatch(DB,source,patchId,"north","no-tool"),/trowel/);
 sqlite.exec("INSERT INTO garden_inventory(kind) VALUES('trowel')");
 assert.deepEqual(plantableDirections(source,(await wildflowerSnapshot(DB)).patches),[]);
 await assert.rejects(editWildflowerPatch(DB,{x:0,y:15},patchId,"north","remote"),/directly next/);
 // Existing saved marker (including pending proposal) cannot be overlapped.
 sqlite.exec("INSERT INTO discovery_marker(id,proposal_id,x,y,note,proposed_at) VALUES(1,'test',13,10,'marker','now')");
 await assert.rejects(editWildflowerPatch(DB,source,patchId,"north","marker"));
 assert.deepEqual({...patch(sqlite)},original);
 sqlite.exec("DELETE FROM discovery_marker");
 await assert.rejects(editWildflowerPatch(DB,{x:12,y:11},patchId,"west","solid"),/empty adjacent/);
 const moved=await editWildflowerPatch(DB,source,patchId,"north","decision:100");
 assert.match(moved.message,/from \(14, 12\) to \(14, 11\)/);
 assert.deepEqual({...patch(sqlite)},{...original,y:10});
 assert.equal((await wildflowerSnapshot(DB)).patches.length,12);
 const snapshot=await publicWorldSnapshot(DB,undefined,false,false,true,undefined,true,true);
 assert.equal(snapshot.wildflowers.patches.find(p=>p.id===patchId).y,10);
 assert.ok(snapshot.world.state.tools.includes("edit_wildflower_patch"));
 await assert.rejects(editWildflowerPatch(DB,{x:13,y:10},patchId,"east","decision:100"));
 assert.deepEqual({...patch(sqlite)},{...original,y:10});
 // Clearing the relocated patch frees exactly one slot in the patch cap.
 await editWildflowerPatch(DB,source,patchId,"clear","decision:101");
 assert.equal(patch(sqlite),undefined);
 const history=sqlite.prepare("SELECT action,detail FROM garden_transactions WHERE source_key in ('decision:100','decision:101') ORDER BY source_key").all();
 assert.deepEqual(history.map(r=>r.action),["move_wildflower_patch","clear_wildflower_patch"]);
 assert.deepEqual(JSON.parse(history[1].detail).from,{x:14,y:11});
 const planted=await plantFlowerSeed(DB,source,"north","decision:102");
 assert.notEqual(planted.id,patchId);
 assert.equal((await wildflowerSnapshot(DB)).patches.length,12);
 assert.equal(patch(sqlite,planted.id).blooms,0);
 assert.equal((await gardenSnapshot(DB)).inventory.filter(i=>i.kind==="trowel").length,1);
 // Existing care still works with the tool occupying a shared bag slot.
 sqlite.exec("INSERT INTO garden_inventory(kind,water_units) VALUES('watering_can',2); UPDATE garden_plots SET planted_at=1,watered_at=NULL WHERE id='plot_002'");
 await waterPlot(DB,{x:11,y:9},"plot_002","water");
 assert.ok(sqlite.prepare("SELECT watered_at FROM garden_plots WHERE id='plot_002'").get().watered_at);
 assert.equal(sqlite.prepare("SELECT water_units FROM garden_inventory WHERE kind='watering_can'").get().water_units,1);
 await pickFlowers(DB,{x:2,y:8},"wildflowers_002","pick",()=>0.9);
 assert.equal(sqlite.prepare("SELECT count(*) n FROM wildflower_inventory WHERE kind='wildflower'").get().n,1);
});

test("actor sees neutral editing capability, buys at store, then sees actual moved patch in next context",async t=>{
 const {DB,sqlite}=fixture(t);cap(sqlite);
 sqlite.exec("UPDATE world_position SET x=10,y=4; UPDATE vending_state SET coins=20; UPDATE world SET state=json_set(state,'$.emotions.hunger',0.1)");
 const env={DB,OPENAI_API_KEY:"offline",COMPACT_CONTEXT:"true",WORLD_EDITING_ENABLED:"true"};
 let request,choice={name:"buy_item",itemId:"trowel"};
 t.mock.method(globalThis,"fetch",async (_url,init)=>{
  request=JSON.parse(init.body);
  const {name,...args}=choice;
  return Response.json({output:[{type:"function_call",name,arguments:JSON.stringify({...args,goal:null,intentDisposition:"keep"})}]});
 });
 assert.match((await tick(env,true)).toolOutcome,/Bought a garden trowel/);
 assert.ok(request.tools.find(t=>t.name==="buy_item").parameters.properties.itemId.enum.includes("trowel"));
 assert.equal(request.tools.find(t=>t.name==="edit_wildflower_patch"),undefined);
 sqlite.exec("UPDATE world_position SET x=13,y=11");
 choice={name:"edit_wildflower_patch",patchId,destination:"north"};
 assert.match((await tick(env,true)).toolOutcome,/Moved wildflowers_001/);
 const edit=request.tools.find(t=>t.name==="edit_wildflower_patch");
 assert.deepEqual(edit.parameters.properties.patchId.enum,[patchId]);
 assert.ok(edit.parameters.properties.destination.enum.includes("north"));
 choice={name:"remember",text:"Observation"};
 await tick(env,true);
 const context=JSON.parse(request.input.split("\n\n")[1]);
 const seen=context.perception.wildflowers.find(p=>p.id===patchId);
 assert.deepEqual([seen.x,seen.y],[14,11]);
 assert.equal(context.garden.inventory.some(i=>i.kind==="trowel"),true);
 assert.ok(context.recentExperiences.some(e=>e.action==="WILDFLOWER_PATCH_MOVED"));
 assert.equal(sqlite.prepare("SELECT subject FROM episodic_memory WHERE event_id=(SELECT id FROM events WHERE action='WILDFLOWER_PATCH_MOVED')").get().subject,patchId);
 // Baseline cannot select editing, even from a copy which has the trowel.
 await tick({...env,WORLD_EDITING_ENABLED:"false"},true);
 assert.equal(request.tools.find(t=>t.name==="edit_wildflower_patch"),undefined);
});


test("hourly patch proof matches committed receipt and current persisted position",()=>{
 const receipt={kind:"tool",action:"WILDFLOWER_PATCH_MOVED",content:"Moved wildflowers_001 from (14, 12) to (14, 11); preserved 3 blooms and regrowth."};
 const requirement={action:receipt.action,contains:"wildflowers_001"};
 assert.equal(matchesCompletionEvent(requirement,receipt,{wildflowers:{patches:[{id:patchId,x:13,y:10}]}}),true);
 assert.equal(matchesCompletionEvent(requirement,receipt,{wildflowers:{patches:[{id:patchId,x:13,y:11}]}}),false);
 const clear={kind:"tool",action:"WILDFLOWER_PATCH_CLEARED",content:"Cleared wildflowers_001 at (14, 11); patch removed, one planting space freed."};
 assert.equal(matchesCompletionEvent({action:clear.action,contains:patchId},clear,{wildflowers:{patches:[]}}),true);
 assert.equal(matchesCompletionEvent({action:clear.action,contains:patchId},clear,{wildflowers:{patches:[{id:patchId,x:13,y:10}]}}),false);
});
