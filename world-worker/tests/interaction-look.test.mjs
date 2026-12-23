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
    assert.ok(!JSON.stringify(request.input).includes('"interactionLook"'),"presentation state must stay out of the decision request");
    return Response.json({output:[{type:"function_call",name,arguments:JSON.stringify({...args,goal:null,intentDisposition:"keep"})}]});
  });
  const go=()=>tick({DB,OPENAI_API_KEY:"offline",COMPACT_CONTEXT:"true"},true);
  assert.match((await go()).toolOutcome,/two free bag slots|No pickable flowers adjacent/);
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
  name="think";args={text:"The patch is quiet."};
  assert.equal((await go()).action,"THINK");
  assert.deepEqual(state().interactionLook,pose);
  name="travel_to";args={x:13,y:12};
  assert.match((await go()).toolOutcome,/no movement/i);
  assert.deepEqual(state().interactionLook,pose);
  args={x:13,y:13};
  assert.match((await go()).toolOutcome,/arrived/);
  assert.equal(state().interactionLook,undefined);
  name="travel_to";args={x:13,y:12};
  assert.match((await go()).toolOutcome,/arrived/);
  assert.equal(state().interactionLook,undefined);
});


test("queued planting turns Nimo toward the actual plot, not the travel heading",async t=>{
  const {DB,sqlite}=isolatedWorld();
  t.after(()=>sqlite.close());
  sqlite.exec(`UPDATE world_position SET x=10,y=8;
    DELETE FROM garden_inventory WHERE kind IN ('seed_packet','carrot_seeds','tomato_seeds');
    INSERT INTO garden_inventory(kind) VALUES ('carrot_seeds');`);
  const state=()=>JSON.parse(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state);
  const mock=t.mock.method(globalThis,"fetch",async()=>Response.json({output:[{type:"function_call",name:"plan_actions",arguments:JSON.stringify({first:"travel_to_object:plot_001",next:[{action:"plant_seed",target:"plot_001",seed:null}]})}]}));
  const go=()=>tick({DB,OPENAI_API_KEY:"offline",COMPACT_CONTEXT:"true",ACTION_SEQUENCES:"true"},true);
  assert.match((await go()).toolOutcome,/beside plot_001/);
  assert.equal(state().interactionLook,undefined);
  assert.match((await go()).toolOutcome,/Planted carrot seeds/);
  const plot=sqlite.prepare("SELECT x,y FROM garden_plots WHERE id='plot_001'").get();
  const position=sqlite.prepare("SELECT x,y FROM world_position WHERE id=1").get();
  assert.deepEqual(state().interactionLook,{from:{...position},target:{...plot},objectId:"plot_001"});
  assert.equal(mock.mock.callCount(),1);
});
