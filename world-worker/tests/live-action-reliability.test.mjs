import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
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
