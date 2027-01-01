import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
const {transferPhysicalItem,groundSnapshot,nearbyGroundItems}=await importTypeScript(new URL("../src/physical-items.ts",import.meta.url));
const {gardenSnapshot}=await importTypeScript(new URL("../src/garden.ts",import.meta.url));
const {publicWorldSnapshot}=await importTypeScript(new URL("../src/world/public-snapshot.ts",import.meta.url));
const {tick}=await loadWorldWorker();
const pos={x:2,y:1};
function fixture(t){
 const f=isolatedWorld();t.after(()=>f.sqlite.close());
 f.sqlite.exec("UPDATE world_position SET x=2,y=1; INSERT INTO garden_inventory(id,kind,water_units,created_at) VALUES(42,'watering_can',2,'original'); INSERT INTO world_food_inventory(id,fruit,picked_at) VALUES(42,'blue','picked'); INSERT INTO wildflower_inventory(id,kind,created_at) VALUES(42,'flower_seed','found');");
 return f;
}
test("ground round trip preserves exact IDs, kind and state across reads",async t=>{
 const {DB,sqlite}=fixture(t);
 for(const id of ["f:42","g:42","w:42"])await transferPhysicalItem(DB,pos,"drop_item",id,"drop-"+id);
 assert.equal((await gardenSnapshot(DB)).inventoryUsed,0);
 assert.equal((await groundSnapshot(DB)).length,3);
 assert.deepEqual((await publicWorldSnapshot(DB)).groundItems,await groundSnapshot(DB));
 assert.equal((await nearbyGroundItems(DB,{x:13,y:13})).length,0);
 await assert.rejects(transferPhysicalItem(DB,pos,"pick_up_item","g:42","drop-g:42")); // duplicate action key
 assert.equal((await groundSnapshot(DB)).length,3);
 for(const id of ["w:42","g:42","f:42"])await transferPhysicalItem(DB,pos,"pick_up_item",id,"pickup-"+id);
 assert.equal((await gardenSnapshot(DB)).inventoryUsed,3);
 assert.equal((await groundSnapshot(DB)).length,0);
 assert.deepEqual({...sqlite.prepare("SELECT * FROM garden_inventory WHERE id=42").get()},{id:42,kind:"watering_can",water_units:2,created_at:"original"});
 assert.equal(sqlite.prepare("SELECT picked_at FROM world_food_inventory WHERE id=42").get().picked_at,"picked");
 assert.equal(sqlite.prepare("SELECT created_at FROM wildflower_inventory WHERE id=42").get().created_at,"found");
 assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE action IN ('ITEM_DROPPED','ITEM_PICKED_UP')").get().n,6);
});
test("pickup rejects a full shared bag, remote item, missing item and duplicate pickup",async t=>{
 const {DB,sqlite}=fixture(t);
 await transferPhysicalItem(DB,pos,"drop_item","g:42","drop");
 for(let i=0;i<7;i++)sqlite.exec("INSERT INTO wildflower_inventory(kind) VALUES('wildflower')");
 await assert.rejects(transferPhysicalItem(DB,pos,"pick_up_item","g:42","full"),/Bag is full/);
 sqlite.exec("DELETE FROM wildflower_inventory WHERE id=(SELECT max(id) FROM wildflower_inventory); UPDATE world_position SET x=13,y=13;");
 await assert.rejects(transferPhysicalItem(DB,{x:13,y:13},"pick_up_item","g:42","remote"),/Stand on or next/);
 sqlite.exec("UPDATE world_position SET x=2,y=1");
 await transferPhysicalItem(DB,pos,"pick_up_item","g:42","pick");
 await assert.rejects(transferPhysicalItem(DB,pos,"pick_up_item","g:42","duplicate"));
 assert.equal((await gardenSnapshot(DB)).inventoryUsed,9);
});
test("real actor tick transfers a carried item and sees the exact ground target",async t=>{
 const {DB,sqlite}=fixture(t);
 let calls=0;const requests=[];
 const env={DB,OPENAI_API_KEY:"offline",COMPACT_CONTEXT:"true",EXACT_ACTION_SCHEMA:"true"};
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
  const p=JSON.parse(init.body);requests.push(p);const data=JSON.parse(p.input.split("\n\n")[1]);
  assert.ok(data.carriedItemIds.some(([id])=>id==="f:42"));
  const name=calls++===0?"drop_item":"pick_up_item";
  if(name==="pick_up_item")assert.ok(data.perception.groundItems.some(([id])=>id==="g:42"));
  return Response.json({output:[{type:"function_call",name,arguments:JSON.stringify({itemId:"g:42",goal:null,intentDisposition:"keep"})}]});
 });
 sqlite.exec("UPDATE world SET next_tick='2000-01-01T00:00:00.000Z'");
 const one=await tick(env,true);assert.equal(one.status,"ok");
 assert.equal((await groundSnapshot(DB)).length,1);
 sqlite.exec("UPDATE world SET next_tick='2000-01-01T00:00:00.000Z'");
 const two=await tick(env,true);assert.equal(two.status,"ok");
 assert.equal((await groundSnapshot(DB)).length,0);
 assert.equal(sqlite.prepare("SELECT water_units FROM garden_inventory WHERE id=42").get().water_units,2);
 console.log("NIMO_PHYSICAL_ITEM_ACTOR_WIRE_BYTES",requests.map(r=>Buffer.byteLength(JSON.stringify(r))));
});
test("hourly pursuit keeps exact item proof after a committed transfer",async()=>{
 const {pinReceipt,matchesCompletionEvent}=await importTypeScript(new URL("../src/decision/hourly-pursuit.mjs",import.meta.url));
 const requirements=[{action:"ITEM_DROPPED",contains:"g:42"},{action:"ITEM_PICKED_UP",contains:"g:42"}];
 const event={kind:"tool",action:"ITEM_DROPPED",content:"Dropped g:42 (watering_can) at (3, 2)."};
 assert.equal(matchesCompletionEvent(requirements[0],event,{}),true);
 assert.equal(pinReceipt(requirements,0,event),requirements);
 assert.equal(matchesCompletionEvent({...requirements[0],contains:"g:43"},event,{}),false);
});
