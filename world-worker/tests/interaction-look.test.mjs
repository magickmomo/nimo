import {test} from "node:test";
import assert from "node:assert/strict";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const {tick,default:worker}=await loadWorldWorker();
test("facing survives idle and clears only after real travel",async t=>{
  const {DB,sqlite}=isolatedWorld();
  t.after(()=>sqlite.close());
  sqlite.exec(`UPDATE world_position SET x=12,y=11;
    INSERT INTO wildflower_inventory(kind) VALUES ${Array(8).fill("('wildflower')").join(",")}`);
  const state=()=>JSON.parse(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state);
  let name="pick_flowers",args={patchId:"wildflowers_001"};
  t.mock.method(globalThis,"fetch",async(_,init)=>{
    const request=JSON.parse(init.body);
    assert.ok(!request.input.includes('"interactionLook"'),"presentation state must stay out of the decision request");
    return Response.json({output:[{type:"function_call",name,arguments:JSON.stringify({...args,goal:null,intentDisposition:"keep"})}]});
  });
  const go=()=>tick({DB,OPENAI_API_KEY:"offline",COMPACT_CONTEXT:"true"},true);
  assert.match((await go()).toolOutcome,/two free bag slots/);
  assert.equal(state().interactionLook,undefined);
  sqlite.exec("DELETE FROM wildflower_inventory WHERE id=(SELECT min(id) FROM wildflower_inventory)");
  assert.match((await go()).toolOutcome,/Picked a wildflower/);
  const pose=state().interactionLook;
  assert.deepEqual(pose.from,{x:12,y:11});
  assert.deepEqual(pose.target,{x:13,y:11});
  assert.equal(pose.objectId,"wildflowers_001");
  const snapshot=await worker.fetch(new Request("https://nimo.test/snapshot",{headers:{Authorization:"Bearer fixture"}}),
    {DB,WORLD_INTERNAL_SECRET:"fixture"},{waitUntil(){}});
  assert.equal(snapshot.status,200);
  assert.deepEqual((await snapshot.json()).world.state.interactionLook,pose);
  name="observe";args={text:"The patch is quiet."};
  assert.equal((await go()).action,"OBSERVE");
  assert.deepEqual(state().interactionLook,pose);
  name="travel_to";args={x:12,y:12};
  assert.match((await go()).toolOutcome,/arrived/);
  assert.equal(state().interactionLook,undefined);
  name="travel_to";args={x:13,y:12};
  assert.match((await go()).toolOutcome,/arrived/);
  assert.equal(state().interactionLook,undefined);
});
