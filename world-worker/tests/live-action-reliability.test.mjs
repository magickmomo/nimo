import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
const {discardFruit}=await importTypeScript(new URL("../src/food.ts",import.meta.url));
const {resolveCoordinateTravel}=await importTypeScript(new URL("../src/navigation.ts",import.meta.url));
const {isWalkable,objectAt,modelPerception,WORLD_SIZE}=await importTypeScript(new URL("../../shared/world-model/world-map.ts",import.meta.url));
const {tick}=await loadWorldWorker();
test("all three occupied coordinates from today's errors resolve to a walkable approach to the same object",()=>{
  for(const [from,x,y] of [[{x:5,y:6},6,8],[{x:7,y:5},7,6],[{x:2,y:7},6,10]]){
    const target=objectAt({x:x-1,y:y-1});
    const r=resolveCoordinateTravel(from,x,y,modelPerception(from,WORLD_SIZE));
    assert.equal(r.objectId,target.id);
    assert.ok(isWalkable(r.to));
    assert.ok([[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy])=>objectAt({x:r.to.x+dx,y:r.to.y+dy})?.id===target.id));
  }
});
test("discard verifies the actual deleted row even when triggers inflate changes",async t=>{
  const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
  sqlite.exec("INSERT INTO world_food_inventory(fruit) VALUES('red')");
  const wrapped={...DB,prepare(sql){const stmt=DB.prepare(sql);return {...stmt,bind(...args){
    const bound=stmt.bind(...args);return {...bound,async run(){const r=await bound.run();if(sql.startsWith("DELETE FROM world_food_inventory"))r.meta.changes*=2;return r;}};
  }};}};
  assert.deepEqual(await discardFruit(wrapped,"red"),{fruit:"red"});
  await assert.rejects(discardFruit(wrapped,"red"),/not in inventory/);
});
test("a full bag hides fruit and flowers; one free slot still cannot offer flowers",async t=>{
  const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
  sqlite.exec("UPDATE world_position SET x=13,y=11; UPDATE world_settings SET hunger_rate=0;");
  const add=sqlite.prepare("INSERT INTO world_food_inventory(fruit) VALUES('amber')");
  for(let n=0;n<9;n++)add.run();
  const env={DB,OPENAI_API_KEY:"offline",OPENAI_MODEL:"gpt-6-luna",COMPACT_CONTEXT:"true",INTEGRATED_ACTION_QUEUE:"true",ACTION_SEQUENCES:"true"};
  let calls=0;
  t.mock.method(globalThis,"fetch",async(_url,init)=>{
    const tool=JSON.parse(init.body).tools[0];
    const menu=JSON.stringify(tool.parameters.properties.now);
    assert.ok(!menu.includes("pick_flowers"));
    if(calls===0)assert.ok(!menu.includes("pick_fruit"));
    calls++;
    return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now:{action:"remember",text:"Offline test.",intentDisposition:"keep"},next:[]})}]});
  });
  assert.equal((await tick(env,true)).status,"ok");
  sqlite.exec("DELETE FROM world_food_inventory WHERE id=(SELECT max(id) FROM world_food_inventory)");
  assert.equal((await tick(env,true)).status,"ok");
  assert.equal(calls,2);
});
test("walking to the current tile records no movement and no error",async t=>{
  const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
  sqlite.exec("UPDATE world_position SET x=5,y=8");
  const env={DB,OPENAI_API_KEY:"offline",OPENAI_MODEL:"gpt-6-luna"};
  t.mock.method(globalThis,"fetch",async()=>Response.json({output:[{type:"function_call",name:"travel_to",arguments:JSON.stringify({x:6,y:9,goal:null,intentDisposition:"keep"})}]}));
  const r=await tick(env,true);
  assert.equal(r.status,"ok");
  assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE action='TRAVEL_UNCHANGED'").get().n,1);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE action IN ('TRAVEL_ERROR','TRAVEL_OK')").get().n,0);
});
