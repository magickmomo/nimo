import test from "node:test";
import assert from "node:assert/strict";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const call=(name,args)=>Response.json({output:[{type:"function_call",name,arguments:JSON.stringify(args)}]});
const plant=()=>call("plant_seed",{plotId:"plot_001",goal:null,intentDisposition:"keep"});
const choose=choice=>call("resolve_action",{choice});
const fixture=async(seeds=[])=>{
  const {DB,sqlite}=isolatedWorld();
  const {tick}=await loadWorldWorker();
  sqlite.exec("UPDATE world_position SET x=10,y=9; DELETE FROM garden_inventory WHERE kind IN ('seed_packet','carrot_seeds','tomato_seeds')");
  for(const seed of seeds)sqlite.prepare("INSERT INTO garden_inventory(kind) VALUES(?)").run(seed);
  const state=()=>JSON.parse(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state);
  const plot=()=>sqlite.prepare("SELECT planted_at,crop FROM garden_plots WHERE id='plot_001'").get();
  const count=()=>sqlite.prepare("SELECT count(*) n FROM garden_inventory WHERE kind IN ('seed_packet','carrot_seeds','tomato_seeds')").get().n;
  return {tick,sqlite,state,plot,count,env:{DB,OPENAI_API_KEY:"offline",COMPACT_CONTEXT:"true",ACTION_SEQUENCES:"true"}};
};

test("a queued travel and plant with a null seed automatically plants the sole carried seed variety",async t=>{
  const {tick,env,sqlite,plot,count,state}=await fixture(["carrot_seeds","carrot_seeds"]);
  sqlite.exec("UPDATE world_position SET x=10,y=8");
  const stub=t.mock.method(globalThis,"fetch",async()=>call("plan_actions",{first:"travel_to_object:plot_001",next:[{action:"plant_seed",target:"plot_001",seed:null}]}));
  assert.match((await tick(env,true)).toolOutcome,/beside plot_001/);
  assert.equal(state().actionSequence.remaining[0].name,"plant_seed");
  assert.match((await tick(env,true)).toolOutcome,/Planted carrot seeds/);
  assert.equal(plot().crop,"carrot");assert.ok(plot().planted_at);assert.equal(count(),1);
  assert.equal(stub.mock.callCount(),1);
});

for(const choice of ["carrot_seeds","cancel","not_held"]){
  test("multiple seed varieties restrict the next actor turn to held seeds or cancel: "+choice,async t=>{
    const {tick,env,plot,count,state}=await fixture(["seed_packet","carrot_seeds","seed_packet"]);
    const requests=[];
    t.mock.method(globalThis,"fetch",async(_url,init)=>{requests.push(JSON.parse(init.body));return requests.length===1?plant():choose(choice)});
    assert.match((await tick(env,true)).toolOutcome,/Nothing planted yet/);
    assert.deepEqual(state().pendingActionResolution,{action:"plant_seed",target:"plot_001"});
    assert.equal(plot().planted_at,null);assert.equal(count(),3);assert.equal(requests.length,1);
    const result=await tick(env,true);
    assert.deepEqual(requests[1].tools.map(x=>x.name),["resolve_action"]);
    assert.deepEqual(new Set(requests[1].tools[0].parameters.properties.choice.enum),new Set(["seed_packet","carrot_seeds","cancel"]));
    assert.ok(JSON.stringify(requests[1]).length<2000,"choice replaces full context with a small request");
    if(choice==="not_held"){assert.equal(result.status,"model_error");assert.equal(count(),3);assert.ok(state().pendingActionResolution);return}
    assert.equal(result.status,"ok");assert.equal(state().pendingActionResolution,undefined);
    if(choice==="cancel"){assert.equal(plot().planted_at,null);assert.equal(count(),3);}
    else {assert.equal(plot().crop,"carrot");assert.ok(plot().planted_at);assert.equal(count(),2);}
  });
}

test("a pending choice rechecks inventory and never plants a missing packet",async t=>{
  const {tick,env,sqlite,state,plot,count}=await fixture(["seed_packet","carrot_seeds"]);
  const stub=t.mock.method(globalThis,"fetch",async()=>plant());
  await tick(env,true);
  sqlite.exec("DELETE FROM garden_inventory WHERE kind IN ('seed_packet','carrot_seeds')");
  const result=await tick(env,true);
  assert.match(result.toolOutcome,/need seeds/);
  assert.equal(state().pendingActionResolution,undefined);assert.equal(plot().planted_at,null);assert.equal(count(),0);
  assert.equal(stub.mock.callCount(),1);
});

test("if only one seed type remains at the next selection turn it is resolved without a new model call",async t=>{
  const {tick,env,sqlite,state,plot,count}=await fixture(["seed_packet","carrot_seeds"]);
  const stub=t.mock.method(globalThis,"fetch",async()=>plant());
  await tick(env,true);
  sqlite.exec("DELETE FROM garden_inventory WHERE kind='seed_packet'");
  assert.match((await tick(env,true)).toolOutcome,/Planted carrot seeds/);
  assert.equal(state().pendingActionResolution,undefined);assert.equal(plot().crop,"carrot");assert.equal(count(),0);
  assert.equal(stub.mock.callCount(),1);
});

test("if the target becomes occupied the pending choice clears without consuming a seed",async t=>{
  const {tick,env,sqlite,state,plot,count}=await fixture(["seed_packet","carrot_seeds"]);
  const stub=t.mock.method(globalThis,"fetch",async()=>plant());
  await tick(env,true);
  sqlite.exec("UPDATE garden_plots SET planted_at=123 WHERE id='plot_001'");
  assert.match((await tick(env,true)).toolOutcome,/no longer empty and adjacent/);
  assert.equal(state().pendingActionResolution,undefined);assert.equal(plot().planted_at,123);assert.equal(count(),2);
  assert.equal(stub.mock.callCount(),1);
});
