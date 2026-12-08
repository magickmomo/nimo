import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const step=(action,target,seed=null)=>({action,target,seed});
const plan=[step("travel_to_object","tree_004"),step("pick_fruit","tree_004"),step("eat_fruit","amber")];
const planArgs=(steps)=>{const [first,...next]=steps;return {first:first ? [first.action,first.target,first.seed].filter(x=>x!==null).join(":") : "",next};};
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
    return call("plan_actions",planArgs(plan));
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
    return requests.length===1?call("plan_actions",planArgs(plan)):observe();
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
      if(requests.length===1)return call("plan_actions",planArgs(plan));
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
      ?call("plan_actions",planArgs([...plan,plan[2]])):observe();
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
    const fetchStub=t.mock.method(globalThis,"fetch",async()=>call("plan_actions",planArgs(plan.slice(0,count))));
    for(let n=0;n<count;n++)assert.equal((await tick(env,true)).status,"ok");
    assert.equal(fetchStub.mock.callCount(),1);
    assert.equal(world(sqlite).actionSequence,undefined);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM world_food_inventory").get().n,count-1);
  });
}
test("a plan cannot use an unavailable first action or an unrelated tool",async t=>{
  const {env,tick,sqlite}=await fixture();
  const invalid=[[step("eat_fruit","amber")],[plan[0],step("draft_social_post","not permitted")],[]];
  t.mock.method(globalThis,"fetch",async()=>call("plan_actions",planArgs(invalid.shift())));
  for(let i=0;i<3;i++)assert.equal((await tick(env,true)).status,"model_error");
  assert.equal(world(sqlite).actionSequence,undefined);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM events WHERE action='TRAVEL_OK'").get().n,0);
});

test("the queue is private and owner pause drops it immediately",async t=>{
  const {env,tick,sqlite}=await fixture();
  const {default:worker}=await loadWorldWorker();
  const settings={...env,WORLD_INTERNAL_SECRET:"test-secret"};
  const requests=t.mock.method(globalThis,"fetch",async()=>call("plan_actions",planArgs(plan)));
  await tick(settings,true);
  assert.equal(world(sqlite).actionSequence.remaining.length,2);
  const marker=new URL("https://world.local");
  const route=(path,init={})=>worker.fetch(new Request(new URL(path,marker),{
    ...init,headers:{Authorization:"Bearer test-secret",...init.headers},
  }),settings,{waitUntil(){}});
  for(const path of ["/snapshot","/snapshot/live"]){
    const resp=await route(path);
    assert.equal(resp.status,200);
    const {world:{state}}=await resp.json();
    assert.equal(state.actionSequence,undefined);
    assert.equal(state.lastActionPlan,undefined);
  }
  assert.equal((await worker.fetch(new Request(new URL("/action-queue",marker)),settings,{waitUntil(){}})).status,401);
  const queued=await route("/action-queue");
  assert.equal(queued.headers.get("cache-control"),"no-store");
  const view=await queued.json();
  assert.deepEqual(view.remaining.map(x=>x.name),["pick_fruit","eat_fruit"]);
  assert.deepEqual(view.lastPlan.steps.map(x=>x.name),["travel_to_object","pick_fruit","eat_fruit"]);
  const paused=await route("/control",{method:"POST",body:JSON.stringify({enabled:false})});
  assert.equal(paused.status,200);
  assert.equal(world(sqlite).actionSequence,undefined);
  assert.equal((await tick(settings,true)).status,"sleeping");
  assert.deepEqual((await (await route("/action-queue")).json()).remaining,[]);
  assert.equal(requests.mock.callCount(),1);
});

function plannerFixture(env,sqlite){
  // Start beside amber tree with a full nine-slot shared bag.
  sqlite.exec(`UPDATE world_position SET x=1,y=6;
    INSERT INTO world_food_inventory(fruit) VALUES ('amber');
    WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<8)
      INSERT INTO wildflower_inventory(kind) SELECT 'wildflower' FROM n;`);
  return {...env,STALL_PLANNER:"true",INTENTION_PROGRESS:"true",API_BUDGET_ENABLED:"true"};
}
const pick=()=>call("pick_fruit",{treeId:"tree_004",goal:"Gather fruit for later",intentDisposition:"keep"});
const billed=(name,args)=>Response.json({
  output:[{type:"function_call",name,arguments:JSON.stringify(args)}],
  usage:{input_tokens:1000,output_tokens:100}
});
const plannerRows=sqlite=>sqlite.prepare("SELECT status,charged,reserved FROM api_budget_calls WHERE purpose='planner'").all();

test("two verified failures escalate once and one Astra call executes three real steps",async t=>{
  const {env,tick,sqlite}=await fixture(), settings=plannerFixture(env,sqlite);
  const req=[];
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    const p=JSON.parse(init.body); req.push(p);
    return p.model==="gpt-6-astra"?billed("plan_actions",planArgs([
      step("discard_wildflower","wildflower"),step("pick_fruit","tree_004"),step("eat_fruit","amber")]))
      :pick();
  });
  assert.match((await tick(settings,true)).toolOutcome,/bag is full/i);
  assert.match((await tick(settings,true)).toolOutcome,/bag is full/i);
  assert.match((await tick(settings,true)).toolOutcome,/discard/i);
  assert.deepEqual(req.map(p=>p.model),["gpt-6-luna","gpt-6-luna","gpt-6-astra"]);
  const planner=req[2], facts=JSON.parse(planner.input.split("\n\n")[1]);
  assert.equal(facts.bag.used,9);
  assert.equal(facts.bag.items.wildflower,8);
  assert.match(facts.blocker.outcome,/bag is full/i);
  assert.equal(facts.blocker.eventIds.length,2);
  assert.ok(Buffer.byteLength(JSON.stringify(planner))+1024<=5000);
  assert.match((await tick(settings,true)).toolOutcome,/PICK OK/);
  assert.match((await tick(settings,true)).toolOutcome,/Ate amber/);
  assert.equal(req.length,3);
  const rows=plannerRows(sqlite);
  assert.ok(rows.length===1&&rows[0].status==="settled"&&rows[0].reserved<=120000&&rows[0].charged<rows[0].reserved);
  assert.equal(JSON.parse(sqlite.prepare("SELECT metadata FROM action_trace WHERE kind='decide' ORDER BY id DESC LIMIT 1").get().metadata).model,"gpt-6-astra");
});

for(const scenario of ["flag off","budget off","day used","monthly cap","provider failure","visitor","critical need"]){
  test(`planner guard: ${scenario}`,async t=>{
    const {env,tick,sqlite}=await fixture(), settings=plannerFixture(env,sqlite);
    const req=[];
    if(scenario==="flag off")delete settings.STALL_PLANNER;
    if(scenario==="budget off")delete settings.API_BUDGET_ENABLED;
    t.mock.method(globalThis,"fetch",async (_url,init)=>{
      const p=JSON.parse(init.body);req.push(p);
      if(p.model==="gpt-6-astra")return new Response("timeout",{status:503});
      return p.tools.length===1&&p.tools[0].name==="reply"
        ?call("reply",{text:"Hello",replyIntent:null,intentDisposition:"keep"}):pick();
    });
    await tick(settings,true);
    await tick(settings,true);
    const date=new Date().toISOString();
    if(scenario==="day used"||scenario==="monthly cap"){
      const period=scenario==="day used"?date.slice(0,10):date.slice(0,7);
      sqlite.prepare("INSERT INTO api_budget_totals(period,purpose,charged) VALUES(?,'planner',?)")
        .run(period,scenario==="day used"?1:1_000_000);
    }
    if(scenario==="visitor")sqlite.exec("INSERT INTO events(kind,content) VALUES('visitor','Hello')");
    if(scenario==="critical need")sqlite.exec("UPDATE world SET state=json_set(state,'$.emotions.hunger',1)");
    const res=await tick(settings,true);
    assert.equal(req.length,3);
    assert.equal(req[2].model,scenario==="provider failure"?"gpt-6-astra":"gpt-6-luna");
    if(scenario==="provider failure"){
      assert.equal(res.status,"model_error");
      assert.equal(plannerRows(sqlite)[0].status,"reserved");
      await tick(settings,true);
      assert.equal(req[3].model,"gpt-6-luna");
    }else assert.equal(plannerRows(sqlite).length,0);
  });
}

test("planner can walk to the shop and complete the quantity choice without a fourth model call",async t=>{
  const {env,tick,sqlite}=await fixture(), settings=plannerFixture(env,sqlite);
  const req=[];
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    const p=JSON.parse(init.body);req.push(p);
    if(p.model==="gpt-6-astra"){
      const facts=JSON.parse(p.input.split("\n\n")[1]);
      assert.ok(facts.reachableObjects.includes("store_001"));
      return billed("plan_actions",planArgs([
        step("travel_to_object","store_001"),step("sell_item","wildflower"),step("confirm_sale","2")]));
    }
    return pick();
  });
  await tick(settings,true);
  await tick(settings,true);
  assert.match((await tick(settings,true)).toolOutcome,/beside store_001/);
  assert.match((await tick(settings,true)).toolOutcome,/How many to sell/);
  assert.match((await tick(settings,true)).toolOutcome,/SELL_ITEM OK/);
  assert.equal(req.length,3);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM wildflower_inventory").get().n,6);
});

test("plan choices expose exact first targets, not stale plot stages or adjacent destinations",async t=>{
  const {env,tick,sqlite}=await fixture();
  sqlite.exec(`UPDATE world_position SET x=10,y=9;
    INSERT INTO garden_inventory(kind,water_units) VALUES('watering_can',0);
    UPDATE garden_plots SET crop='turnip',planted_at=1,watered_at=NULL WHERE id='plot_001';`);
  let choices;
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    choices=JSON.parse(init.body).tools.find(x=>x.name==="plan_actions").parameters.properties.first.enum;
    return observe();
  });
  assert.equal((await tick(env,true)).status,"ok");
  assert.ok(choices.includes("water_plot:plot_001")); // The empty can still has in-world feedback.
  assert.ok(!choices.includes("travel_to_object:plot_001"));
  assert.ok(!choices.some(s=>s.startsWith("plant_seed:plot_001")||s==="harvest_crop:plot_001"));
  sqlite.exec("UPDATE garden_plots SET watered_at=unixepoch()*1000 WHERE id='plot_001'");
  assert.equal((await tick(env,true)).status,"ok");
  assert.ok(!choices.includes("water_plot:plot_001"));
});

test("matched watering replay compares paid calls, elapsed time and read statements under the normal tick gate",async t=>{
  const start=Date.parse("2026-12-08T12:00:00Z");
  t.mock.timers.enable({apis:["Date"],now:start});
  let sends, usePlans;
  const route=[
    ["travel_to_object",{objectId:"well_001"}],
    ["fill_can",{}],
    ["travel_to_object",{objectId:"plot_001"}],
    ["water_plot",{plotId:"plot_001"}],
  ];
  const stub=t.mock.method(globalThis,"fetch",async (_url,init)=>{
    const p=JSON.parse(init.body);
    assert.equal(p.model,"gpt-6-luna");
    const position=++sends;
    if(position===1&&usePlans){
      assert.ok(p.tools.find(x=>x.name==="plan_actions").parameters.properties.first.enum.includes("travel_to_object:well_001"));
      return call("plan_actions",planArgs([step("travel_to_object","well_001"),step("fill_can","well_001"),step("travel_to_object","plot_001")]));
    }
    const [name,args]=route[usePlans?3:position-1]??[];
    assert.ok(name,"unexpected additional request");
    return call(name,{...args,goal:null,intentDisposition:"keep"});
  });
  const stats=[];
  for(const [mode,plans,fast] of [["single",false,false],["normal queue",true,false],["fast queue",true,true]]){
    t.mock.timers.setTime(start);
    sends=0;usePlans=plans;
    const {env,tick,sqlite}=await fixture();
    sqlite.exec(`UPDATE world_position SET x=10,y=9;
      UPDATE world SET next_tick='2026-12-08T12:00:00.000Z',state=json_remove(state,'$.lastTick') WHERE id=1;
      INSERT INTO garden_inventory(kind,water_units) VALUES('watering_can',0);
      UPDATE garden_plots SET crop='turnip',planted_at=1,watered_at=NULL WHERE id='plot_001';`);
    let reads=0,checks=0,turns=0;
    const prepare=env.DB.prepare;
    const instrument=stmt=>({...stmt,bind:(...values)=>instrument(stmt.bind(...values)),
      first:(...args)=>{reads++;return stmt.first(...args);},all:()=>{reads++;return stmt.all();}});
    const DB={...env.DB,prepare:sql=>instrument(prepare(sql))};
    for(let i=0;i<30;i++){
      const r=await tick({...env,DB,OPENAI_MODEL:"gpt-6-luna",ACTION_SEQUENCES:plans?"true":"false",FAST_ACTION_QUEUE:fast?"true":"false"});
      checks++;
      assert.ok(["ok","not_due","action_in_progress"].includes(r.status),JSON.stringify(r));
      if(r.status==="ok")turns++;
      if(sqlite.prepare("SELECT watered_at FROM garden_plots WHERE id='plot_001'").get().watered_at!==null)break;
      const early=(r.status==="action_in_progress"||r.queuedNext);
      const elapsed=Date.now()-start;
      t.mock.timers.setTime(start+elapsed+(early?2000:10000));
    }
    assert.ok(sqlite.prepare("SELECT watered_at FROM garden_plots WHERE id='plot_001'").get().watered_at);
    stats.push({mode,simulatedSeconds:(Date.now()-start)/1000,turns,modelCalls:sends,readStatements:reads,checks});
  }
  assert.equal(stub.mock.callCount(),8);
  assert.deepEqual(stats.map(x=>[x.turns,x.modelCalls]),[[4,4],[4,2],[4,2]]);
  assert.ok(stats[2].simulatedSeconds<stats[1].simulatedSeconds);
  assert.ok(stats[2].readStatements<=stats[1].readStatements);
  console.log("MATCHED_QUEUE_REPLAY",JSON.stringify(stats));
});

test("a fast queue invalidation does not accelerate the next paid call",async t=>{
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2026-12-08T12:00:00Z")});
  const {env,tick,sqlite}=await fixture();
  const settings={...env,FAST_ACTION_QUEUE:"true"};
  sqlite.exec("UPDATE world SET next_tick='2026-12-08T12:00:00.000Z',state=json_remove(state,'$.lastTick')");
  let requests=0;
  const calls=t.mock.method(globalThis,"fetch",async()=>++requests===1?call("plan_actions",planArgs(plan)):observe());
  assert.equal((await tick(settings)).queuedNext,true);
  t.mock.timers.tick(2000);
  sqlite.exec("UPDATE world_food_trees SET last_seen_stock=0 WHERE id='tree_004'");
  assert.equal((await tick(settings)).status,"not_due");
  assert.equal(world(sqlite).actionSequence,undefined);
  assert.equal(calls.mock.callCount(),1);
  t.mock.timers.tick(27999);
  assert.equal((await tick(settings)).status,"not_due");
  t.mock.timers.tick(1);
  assert.equal((await tick(settings)).action,"OBSERVE");
  assert.equal(calls.mock.callCount(),2);
});
