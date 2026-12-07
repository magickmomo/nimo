import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const step=(action,target,seed=null)=>({action,target,seed});
const plan=[step("travel_to_object","tree_004"),step("pick_fruit","tree_004"),step("eat_fruit","amber")];
const call=(name,args)=>Response.json({output:[{type:"function_call",name,arguments:JSON.stringify(args)}]});
const observe=()=>call("observe",{text:"Looking around.",intentDisposition:"keep"});
const world=sqlite=>JSON.parse(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state);
const models=sqlite=>sqlite.prepare("SELECT count(*) AS n FROM decisions").get().n;
const fixture=async()=>{
  const {DB,sqlite}=isolatedWorld();
  const {tick}=await loadWorldWorker();
  sqlite.exec(`UPDATE world_position SET x=4,y=6;
    UPDATE world_food_trees SET seen_fruit='amber',last_seen_stock=3,last_inspected_at='2026-12-07' WHERE id='tree_004';`);
  return {tick,sqlite,env:{DB,OPENAI_API_KEY:"offline",ACTION_SEQUENCES:"true",COMPACT_CONTEXT:"true"}};
};

test("one model choice runs three dependent real tools on separate turns",async t=>{
  const {env,tick,sqlite}=await fixture();
  const requests=[];
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    requests.push(JSON.parse(init.body));
    return call("plan_actions",{steps:plan});
  });
  assert.match((await tick(env,true)).toolOutcome,/beside tree_004/);
  assert.ok(requests[0].tools.some(x=>x.name==="plan_actions"));
  assert.ok(requests[0].tools.some(x=>x.name==="travel_to_object"));
  assert.equal(world(sqlite).actionSequence.remaining.length,2);
  assert.match((await tick(env,true)).toolOutcome,/PICK OK.*amber/);
  assert.equal(world(sqlite).actionSequence.remaining.length,1);
  assert.match((await tick(env,true)).toolOutcome,/Ate amber fruit/);
  assert.equal(world(sqlite).actionSequence,undefined);
  assert.equal(requests.length,1);
  assert.equal(models(sqlite),1);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM world_food_inventory").get().n,0);
});

test("a failed action reports what happened and cancels the unrun tail",async t=>{
  const {env,tick,sqlite}=await fixture();
  const requests=[];
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    requests.push(JSON.parse(init.body));
    return requests.length===1?call("plan_actions",{steps:plan}):observe();
  });
  await tick(env,true);
  sqlite.exec("UPDATE world_food_trees SET stock=0 WHERE id='tree_004'");
  assert.match((await tick(env,true)).toolOutcome,/Tree is empty/);
  assert.equal(world(sqlite).actionSequence,undefined);
  assert.equal(models(sqlite),1);
  await tick(env,true);
  assert.equal(models(sqlite),2);
  assert.match(requests[1].input,/Tree is empty/);
});

for(const reason of ["new critical need","visitor","expired","no longer offered"]){
  test(`queued steps yield to ${reason}`,async t=>{
    const {env,tick,sqlite}=await fixture();
    const requests=[];
    t.mock.method(globalThis,"fetch",async (_url,init)=>{
      requests.push(JSON.parse(init.body));
      if(requests.length===1)return call("plan_actions",{steps:plan});
      if(reason==="visitor")return call("reply",{text:"Hello",replyIntent:null,intentDisposition:"keep"});
      return observe();
    });
    await tick(env,true);
    if(reason==="new critical need")sqlite.exec("UPDATE world SET state=json_set(state,'$.emotions.hunger',1)");
    if(reason==="visitor")sqlite.exec("INSERT INTO events(kind,content) VALUES('visitor','Hello')");
    if(reason==="expired")sqlite.exec("UPDATE world SET state=json_set(state,'$.actionSequence.expiresAt',0)");
    if(reason==="no longer offered")sqlite.exec("UPDATE world_food_trees SET last_seen_stock=0 WHERE id='tree_004'");
    assert.equal((await tick(env,true)).status,"ok");
    assert.equal(world(sqlite).actionSequence,undefined);
    assert.equal(models(sqlite),2);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM world_food_inventory").get().n,0);
    if(reason==="visitor")assert.deepEqual(requests[1].tools.map(x=>x.name),["reply"]);
  });
}
test("single actions work with the feature flag off and malformed plans are rejected before any step",async t=>{
  const {env,tick,sqlite}=await fixture();
  let supplied;
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    supplied=JSON.parse(init.body);
    return supplied.tools.some(x=>x.name==="plan_actions")
      ?call("plan_actions",{steps:[...plan,plan[2]]}):observe();
  });
  assert.equal((await tick({...env,ACTION_SEQUENCES:undefined},true)).action,"OBSERVE");
  assert.ok(!supplied.tools.some(x=>x.name==="plan_actions"));
  assert.equal((await tick(env,true)).status,"model_error");
  assert.equal(world(sqlite).actionSequence,undefined);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM events WHERE action='TRAVEL_OK'").get().n,0);
});

for(const count of [1,2]){
  test(`a valid ${count}-step plan runs exactly ${count} steps`,async t=>{
    const {env,tick,sqlite}=await fixture();
    const fetchStub=t.mock.method(globalThis,"fetch",async()=>call("plan_actions",{steps:plan.slice(0,count)}));
    for(let n=0;n<count;n++)assert.equal((await tick(env,true)).status,"ok");
    assert.equal(fetchStub.mock.callCount(),1);
    assert.equal(world(sqlite).actionSequence,undefined);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM world_food_inventory").get().n,count-1);
  });
}
test("a plan cannot use an unavailable first action or an unrelated tool",async t=>{
  const {env,tick,sqlite}=await fixture();
  const invalid=[[step("eat_fruit","amber")],[plan[0],step("draft_social_post","not permitted")],[]];
  t.mock.method(globalThis,"fetch",async()=>call("plan_actions",{steps:invalid.shift()}));
  for(let i=0;i<3;i++)assert.equal((await tick(env,true)).status,"model_error");
  assert.equal(world(sqlite).actionSequence,undefined);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM events WHERE action='TRAVEL_OK'").get().n,0);
});

test("the queue is private and owner pause drops it immediately",async t=>{
  const {env,tick,sqlite}=await fixture();
  const {default:worker}=await loadWorldWorker();
  const settings={...env,WORLD_INTERNAL_SECRET:"test-secret"};
  const requests=t.mock.method(globalThis,"fetch",async()=>call("plan_actions",{steps:plan}));
  await tick(settings,true);
  assert.equal(world(sqlite).actionSequence.remaining.length,2);
  const marker=new URL("https://world.local");
  const route=(path,init={})=>worker.fetch(new Request(new URL(path,marker),{
    ...init,headers:{Authorization:"Bearer test-secret",...init.headers},
  }),settings,{waitUntil(){}});
  for(const path of ["/snapshot","/snapshot/live"]){
    const resp=await route(path);
    assert.equal(resp.status,200);
    assert.equal((await resp.json()).world.state.actionSequence,undefined);
  }
  const paused=await route("/control",{method:"POST",body:JSON.stringify({enabled:false})});
  assert.equal(paused.status,200);
  assert.equal(world(sqlite).actionSequence,undefined);
  assert.equal((await tick(settings,true)).status,"sleeping");
  assert.equal(requests.mock.callCount(),1);
});
