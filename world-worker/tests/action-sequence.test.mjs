import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const step=(action,target,seed=null)=>({action,target,seed});
const plan=[step("travel_to_object","tree_004"),step("pick_fruit","tree_004"),step("eat_item","amber")];
const planArgs=(steps)=>{const [first,...next]=steps;return {first:first ? [first.action,first.target,first.seed].filter(x=>x!==null).join(":") : "",next};};
const call=(name,args)=>Response.json({output:[{type:"function_call",name,arguments:JSON.stringify(args)}]});
const remember=()=>call("remember",{text:"Looking around.",intentDisposition:"keep"});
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
  assert.equal(world(sqlite).actionQueueStats.queuedCompleted,2);
  assert.equal(world(sqlite).actionQueueStats.threeCompleted,1);
  assert.equal(requests.length,1);
  assert.equal(models(sqlite),1);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM world_food_inventory").get().n,0);
});

test("a failed action reports what happened and cancels the unrun tail",async t=>{
  const {env,tick,sqlite}=await fixture();
  const requests=[];
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    requests.push(JSON.parse(init.body));
    return requests.length===1?call("plan_actions",planArgs(plan)):remember();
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
      return remember();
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
      ?call("plan_actions",planArgs([...plan,plan[2]])):remember();
  });
  assert.equal((await tick({...env,ACTION_SEQUENCES:undefined},true)).action,"REMEMBER");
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
  const invalid=[[step("eat_item","amber")],[plan[0],step("draft_social_post","not permitted")],[]];
  t.mock.method(globalThis,"fetch",async()=>call("plan_actions",planArgs(invalid.shift())));
  for(let i=0;i<3;i++)assert.equal((await tick(env,true)).status,"model_error");
  assert.equal(world(sqlite).actionSequence,undefined);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM events WHERE action='TRAVEL_OK'").get().n,0);
});

test("the queue is private and owner pause drops it immediately",async t=>{
  // The queue endpoint hides plans at night; this fixture tests a daytime owner pause.
  t.mock.timers.enable({apis:["Date"],now:new Date("2026-12-08T12:00:00.000Z")});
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
  assert.deepEqual(view.remaining.map(x=>x.name),["pick_fruit","eat_item"]);
  assert.deepEqual(view.lastPlan.steps.map(x=>x.name),["travel_to_object","pick_fruit","eat_item"]);
  const paused=await route("/control",{method:"POST",body:JSON.stringify({enabled:false})});
  assert.equal(paused.status,200);
  assert.equal(world(sqlite).actionSequence,undefined);
  assert.equal((await tick(settings,true)).status,"sleeping");
  assert.deepEqual((await (await route("/action-queue")).json()).remaining,[]);
  assert.equal(requests.mock.callCount(),1);
});

test("plan choices expose exact first targets, not stale plot stages or adjacent destinations",async t=>{
  const {env,tick,sqlite}=await fixture();
  sqlite.exec(`UPDATE world_position SET x=10,y=9;
    INSERT INTO garden_inventory(kind,water_units) VALUES('watering_can',0);
    UPDATE garden_plots SET crop='turnip',planted_at=1,watered_at=NULL WHERE id='plot_001';`);
  let choices;
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    choices=JSON.parse(init.body).tools.find(x=>x.name==="plan_actions").parameters.properties.first.enum;
    return remember();
  });
  assert.equal((await tick(env,true)).status,"ok");
  assert.ok(!choices.includes("water_plot:plot_001"));
  assert.ok(choices.includes("travel_to_object:well_001"));
  assert.ok(!choices.includes("travel_to_object:plot_001"));
  assert.ok(!choices.some(s=>s.startsWith("plant_seed:plot_001")||s==="harvest_crop:plot_001"));
  sqlite.exec("UPDATE garden_plots SET watered_at=unixepoch()*1000 WHERE id='plot_001'");
  assert.equal((await tick(env,true)).status,"ok");
  assert.ok(!choices.includes("water_plot:plot_001"));
});

test("a queued trip for an already watered crop is cancelled before walking to the well",async t=>{
  const {env,tick,sqlite}=await fixture();
  t.after(()=>sqlite.close());
  const now=Date.now();
  sqlite.exec(`UPDATE world_position SET x=10,y=9;
    INSERT INTO garden_inventory(kind,water_units) VALUES('watering_can',0);
    UPDATE garden_plots SET crop='turnip',planted_at=1,watered_at=${now} WHERE id='plot_001';`);
  const queue={remaining:[{name:"travel_to_object",objectId:"well_001"},{name:"water_plot",plotId:"plot_001"}],
    expiresAt:now+300_000,criticalAtStart:false};
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.actionSequence',json(?))").run(JSON.stringify(queue));
  const stub=t.mock.method(globalThis,"fetch",async (_url,init)=>{
    const p=JSON.parse(init.body);
    assert.match(JSON.parse(p.input.split("\n\n")[1]).watering,/already watered/);
    return remember();
  });
  await tick(env,true);
  assert.equal(stub.mock.callCount(),1);
  assert.equal(world(sqlite).actionSequence,undefined);
  assert.deepEqual({...sqlite.prepare("SELECT x,y FROM world_position").get()},{x:10,y:9});
  assert.match(sqlite.prepare("SELECT content FROM events WHERE action='PLAN_STOPPED'").get().content,/plot_001 is already watered/);
});

test("matched watering replay compares paid calls, elapsed time and read statements under the normal tick gate",async t=>{
  const start=Date.parse("2026-12-08T12:00:00Z");
  t.mock.timers.enable({apis:["Date"],now:start});
  let sends, usePlans, integrated;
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
    const tail=[step("fill_can","well_001"),step("travel_to_object","plot_001")];
    if(integrated){
      assert.deepEqual(p.tools.map(x=>x.name),["decide_turn"]);
      return position===1?integratedCall(p,travelChoice(p,"well_001"),tail)
        :integratedCall(p,{action:"water",target:"plot_001"});
    }
    if(position===1&&usePlans){
      assert.ok(p.tools.find(x=>x.name==="plan_actions").parameters.properties.first.enum.includes("travel_to_object:well_001"));
      return call("plan_actions",planArgs([step("travel_to_object","well_001"),step("fill_can","well_001"),step("travel_to_object","plot_001")]));
    }
    const [name,args]=route[usePlans?3:position-1]??[];
    assert.ok(name,"unexpected additional request");
    return call(name,{...args,goal:null,intentDisposition:"keep"});
  });
  const stats=[];
  for(const [mode,plans,fast] of [["single",false,false],["normal queue",true,false],["fast queue",true,true],["integrated fast queue",true,true]]){
    t.mock.timers.setTime(start);
    sends=0;usePlans=plans;integrated=mode==="integrated fast queue";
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
      const r=await tick({...env,DB,OPENAI_MODEL:"gpt-6-luna",ACTION_SEQUENCES:plans?"true":"false",FAST_ACTION_QUEUE:fast?"true":"false",INTEGRATED_ACTION_QUEUE:integrated?"true":"false"});
      checks++;
      assert.ok(["ok","not_due","action_in_progress"].includes(r.status),JSON.stringify(r));
      if(r.status==="ok")turns++;
      if(sqlite.prepare("SELECT watered_at FROM garden_plots WHERE id='plot_001'").get().watered_at!==null)break;
      const wait=r.queuedNext?5000:r.status==="action_in_progress"?2000:10000;
      const elapsed=Date.now()-start;
      t.mock.timers.setTime(start+elapsed+wait);
    }
    assert.ok(sqlite.prepare("SELECT watered_at FROM garden_plots WHERE id='plot_001'").get().watered_at);
    stats.push({mode,simulatedSeconds:(Date.now()-start)/1000,turns,modelCalls:sends,readStatements:reads,checks});
  }
  assert.equal(stub.mock.callCount(),10);
  assert.deepEqual(stats.map(x=>[x.turns,x.modelCalls]),[[4,4],[4,2],[4,2],[4,2]]);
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
  const calls=t.mock.method(globalThis,"fetch",async()=>++requests===1?call("plan_actions",planArgs(plan)):remember());
  assert.equal((await tick(settings)).queuedNext,true);
  t.mock.timers.tick(4999);
  assert.equal((await tick(settings)).status,"not_due");
  assert.equal(world(sqlite).actionSequence.remaining.length,2);
  t.mock.timers.tick(1);
  sqlite.exec("UPDATE world_food_trees SET last_seen_stock=0 WHERE id='tree_004'");
  assert.equal((await tick(settings)).status,"not_due");
  assert.equal(world(sqlite).actionSequence,undefined);
  assert.equal(calls.mock.callCount(),1);
  t.mock.timers.tick(24999);
  assert.equal((await tick(settings)).status,"not_due");
  t.mock.timers.tick(1);
  assert.equal((await tick(settings)).action,"REMEMBER");
  assert.equal(calls.mock.callCount(),2);
});

// Recorded engine-level steps retain canonical receipt IDs. Express them in
// the actual generic wire contract for integrated requests.
function travelRef(p,id){
  if(!p)return 99999;
  const context=JSON.parse(p.input.split("\n\n")[1]);
  const offer=context.availability.availableHere.find(x=>x.action==="travel"&&x.kind==="object");
  return Number(offer?.target.split(" ").find(x=>x.endsWith("="+id))?.split("=")[0])||99999;
}
const genericTail=(p,next)=>Array.isArray(next)?next.map(s=>{
  if(!s)return s;
  switch(s.action){
    case "travel_to_object":return {action:"travel",kind:"object",target:s.target};
    case "pick_fruit":return {action:"collect",kind:"fruit",target:s.target};
    case "eat_item":return {action:"eat",target:s.target};
    case "fill_can":return {action:"fill",target:"watering_can"};
    case "sell_item":return {action:"sell",operation:"quote",target:s.target};
    default:return s;
  }
}):next;
const integratedCall=(p,choice,next=[])=>call("decide_turn",{
  now:{choice,goal:null,intentDisposition:"keep"},next:genericTail(p,next),
});
const travelChoice=(p,id)=>({action:"travel",kind:"object",target:travelRef(p,id)});
const integratedSettings=env=>({...env,INTEGRATED_ACTION_QUEUE:"true"});

test("one integrated decision feeds the engine; the meal uses the newly picked fruit, not the same fruit already in the bag",async t=>{
  const {env,tick,sqlite}=await fixture();
  sqlite.exec("INSERT INTO world_food_inventory(id,fruit) VALUES(11,'amber')");
  const mock=t.mock.method(globalThis,"fetch",async (_url,init)=>{
    const request=JSON.parse(init.body);
    assert.deepEqual(request.tools.map(x=>x.name),["decide_turn"]);
    const fields=request.tools[0].parameters.properties;
    assert.equal(fields.next.maxItems,2);
    assert.ok(fields.now.anyOf.flatMap(x=>x.properties.choice?.anyOf??[]).some(x=>x.properties.action.enum.includes("travel")&&x.properties.kind?.enum.includes("object")&&x.properties.target.enum.includes(travelRef(request,"tree_004"))));
    return integratedCall(request,travelChoice(request,"tree_004"),plan.slice(1));
  });
  const settings=integratedSettings(env);
  assert.match((await tick(settings,true)).toolOutcome,/beside tree_004/);
  assert.match((await tick(settings,true)).toolOutcome,/PICK OK.*amber/);
  const selected=world(sqlite).actionSequence;
  assert.ok(selected.integrated);
  assert.equal(selected.nextPickedFruitId,12);
  assert.match((await tick(settings,true)).toolOutcome,/Ate amber fruit/);
  assert.deepEqual(sqlite.prepare("SELECT id FROM world_food_inventory").all().map(x=>x.id),[11]);
  assert.equal(world(sqlite).actionSequence,undefined);
  assert.equal(mock.mock.callCount(),1);
  assert.equal(models(sqlite),1);
});

test("changed fruit stops an integrated plan even when an older matching fruit is available",async t=>{
  const {env,tick,sqlite}=await fixture();
  sqlite.exec("INSERT INTO world_food_inventory(id,fruit) VALUES(11,'amber')");
  const mock=t.mock.method(globalThis,"fetch",async(_url,init)=>{const p=JSON.parse(init.body);return integratedCall(p,travelChoice(p,"tree_004"),plan.slice(1));});
  const settings=integratedSettings(env);
  await tick(settings,true);
  sqlite.exec("UPDATE world_food_trees SET fruit='blue' WHERE id='tree_004'");
  assert.match((await tick(settings,true)).toolOutcome,/PICK OK.*blue/);
  assert.equal(world(sqlite).actionSequence,undefined);
  assert.deepEqual(sqlite.prepare("SELECT fruit FROM world_food_inventory ORDER BY id").all().map(x=>x.fruit),["amber","blue"]);
  assert.match(sqlite.prepare("SELECT content FROM events WHERE action='PLAN_STOPPED'").get().content,/did not confirm/);
  assert.equal(mock.mock.callCount(),1);
});

test("stale first targets, invalid first arguments, and bypassing the wrapper still fail closed",async t=>{
  const {env,tick,sqlite}=await fixture();
  const settings=integratedSettings(env);
  const responses=[
    integratedCall(null,{action:"travel",kind:"object",target:99999},plan.slice(1)),
    integratedCall(null,{action:"travel",kind:"object"},[null]),
    call("travel_to_object",{objectId:"tree_004",goal:null,intentDisposition:"keep"}),
  ];
  t.mock.method(globalThis,"fetch",async()=>responses.shift());
  for(let i=0;i<3;i++)assert.equal((await tick(settings,true)).status,"model_error");
  assert.equal(world(sqlite).actionSequence,undefined);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM events WHERE action='TRAVEL_OK'").get().n,0);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM action_trace WHERE kind='decide' AND status='failed'").get().n,3);
  sqlite.close();
});

for(const [label,next,reason] of [
  ["non-array",null,"plan_length_invalid"],
  ["too many steps",plan,"plan_length_invalid"],
  ["invalid step after a valid step",[plan[1],step("confirm_sale","untrusted-tail")],"plan_step_invalid"],
  ["terminal action before another step",[step("sell_item","turnip"),plan[2]],"plan_step_invalid"],
]){
  test(`a ${label} follow-up drops the entire tail but still executes the valid first action`,async t=>{
    const {env,tick,sqlite}=await fixture();
    const settings=integratedSettings(env);
    const mock=t.mock.method(globalThis,"fetch",async(_url,init)=>mock.mock.callCount()===0
      ? integratedCall(JSON.parse(init.body),travelChoice(JSON.parse(init.body),"tree_004"),next)
      : call("decide_turn",{now:{action:"remember",text:"Noted.",intentDisposition:"keep"},next:[]}));
    assert.match((await tick(settings,true)).toolOutcome,/beside tree_004/);
    assert.equal(models(sqlite),1);
    assert.equal(world(sqlite).actionSequence,undefined);
    const trace=sqlite.prepare("SELECT status,metadata FROM action_trace WHERE kind='decide'").get();
    assert.equal(trace.status,"completed");
    assert.equal(JSON.parse(trace.metadata).sequenceTailDropped,reason);
    assert.equal(JSON.parse(trace.metadata).sequenceLength,undefined);
    assert.doesNotMatch(trace.metadata,/untrusted-tail/);
    assert.equal((await tick(settings,true)).action,"REMEMBER");
    assert.equal(mock.mock.callCount(),2);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM world_food_inventory").get().n,0);
    sqlite.close();
  });
}

test("creative actions drop follow-ups and still use the actual drawing validator",async t=>{
  const {env,tick,sqlite}=await fixture();
  sqlite.exec(`INSERT INTO nimo_sketchbook VALUES(1,'2026-12-12','fixture');
    INSERT INTO nimo_sketches(title,intention) VALUES('Page','Draw a curve');`);
  const marks={target:1,strokes:[{media:"pencil",width:3,color:"#aa88cc",
    geometry:{shape:"curve",start:[10,30],control:[50,5],end:[95,38]}}]};
  const settings=integratedSettings(env);
  let i=0;
  t.mock.method(globalThis,"fetch",async(_url,init)=>integratedCall(JSON.parse(init.body),{action:"sketch",operation:"draw",...marks,...(i++===0?{strokes:[]}: {})},[plan[0]]));
  assert.equal((await tick(settings,true)).status,"model_error");
  assert.equal(sqlite.prepare("SELECT stroke_count AS n FROM nimo_sketches").get().n,0);
  assert.match((await tick(settings,true)).toolOutcome,/Added 1 pencil/);
  assert.equal(sqlite.prepare("SELECT stroke_count AS n FROM nimo_sketches").get().n,1);
  assert.equal(world(sqlite).actionSequence,undefined);
  const selected=sqlite.prepare("SELECT metadata FROM action_trace WHERE kind='decide' AND status='completed'").get();
  assert.equal(JSON.parse(selected.metadata).sequenceTailDropped,"plan_step_invalid");
  sqlite.close();
});

test("the same offline meal uses three calls with today's single choices and one with the integrated queue",async t=>{
  const reports=[];
  for(const integrated of [false,true]){
    const {env,tick,sqlite}=await fixture();
    const requests=[];
    const fullFlags={INTENTION_PROGRESS:"true",STRUCTURED_THINKING:"true",REFLECTION_COMMITMENTS:"true",
      SOCIAL_DRAFTS_ENABLED:"true",REFLECTION_FOLLOW_THROUGH:"true",ACTION_SEQUENCES:"true"};
    const mock=t.mock.method(globalThis,"fetch",async (_url,init)=>{
      const request=JSON.parse(init.body);
      requests.push(request);
      if(integrated)return integratedCall(request,travelChoice(request,"tree_004"),plan.slice(1));
      const [name,args]=[["travel_to_object",{objectId:"tree_004"}],["pick_fruit",{treeId:"tree_004"}],
        ["eat_item",{item:"amber"}]][requests.length-1];
      assert.ok(request.tools.some(x=>x.name==="plan_actions"),"baseline has the separate planning option");
      return call(name,{...args,goal:null,intentDisposition:"keep"});
    });
    const settings={...env,...fullFlags,...(integrated?{INTEGRATED_ACTION_QUEUE:"true"}:{})};
    const outcomes=[];
    for(let i=0;i<3;i++)outcomes.push((await tick(settings,true)).toolOutcome);
    assert.match(outcomes.at(-1),/Ate amber fruit/);
    reports.push({calls:requests.length,first:requests[0]});
    mock.mock.restore();
    sqlite.close();
  }
  assert.deepEqual(reports.map(r=>r.calls),[3,1]);
  if(process.env.NIMO_QUEUE_PAYLOAD_SAMPLE){
    const {writeFileSync}=await import("node:fs");
    writeFileSync(process.env.NIMO_QUEUE_PAYLOAD_SAMPLE,JSON.stringify(reports));
  }
});

for(const stop of ["empty tree","critical need","visitor","disabled prototype","lost receipt"]){
  test(`integrated queue safely stops for ${stop}`,async t=>{
    const {env,tick,sqlite}=await fixture();
    sqlite.exec("INSERT INTO world_food_inventory(id,fruit) VALUES(11,'amber')");
    const settings=integratedSettings(env);
    let calls=0;
    t.mock.method(globalThis,"fetch",async (_url,init)=>{
      const p=JSON.parse(init.body);
      if(++calls===1)return integratedCall(p,travelChoice(p,"tree_004"),plan.slice(1));
      if(stop==="visitor"){
        assert.deepEqual(p.tools.map(x=>x.name),["reply"]);
        return call("reply",{text:"Hello",replyIntent:null,intentDisposition:"keep"});
      }
      if(stop==="disabled prototype")return remember();
      if(p.tools.some(x=>x.name==="decide_turn"))return call("decide_turn",{now:{action:"remember",text:"Noted.",intentDisposition:"keep"},next:[]});
      return remember();
    });
    await tick(settings,true);
    if(stop==="empty tree")sqlite.exec("UPDATE world_food_trees SET stock=0 WHERE id='tree_004'");
    if(stop==="critical need")sqlite.exec("UPDATE world SET state=json_set(state,'$.emotions.hunger',1)");
    if(stop==="visitor")sqlite.exec("INSERT INTO events(kind,content) VALUES('visitor','Hello')");
    if(stop==="lost receipt"){
      await tick(settings,true);
      sqlite.exec("DELETE FROM world_food_inventory WHERE id=12");
    }
    await tick(stop==="disabled prototype"?env:settings,true);
    assert.equal(world(sqlite).actionSequence,undefined);
    assert.deepEqual(sqlite.prepare("SELECT id FROM world_food_inventory").all().map(x=>x.id),[11]);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM events WHERE action='EAT_OK'").get().n,0);
    assert.equal(calls,["empty tree","lost receipt"].includes(stop)?1:2);
    sqlite.close();
  });
}

test("a fuller context keeps typed creative, project and garden options in the same decision format",async t=>{
  const snapshots=[];
  for(const integrated of [false,true]){
    const {env,tick,sqlite}=await fixture();
    sqlite.exec(`UPDATE world SET state=json_set(state,'$.currentGoal','Sketch the near tree and compare its silhouette') WHERE id=1;
      INSERT INTO nimo_sketchbook VALUES(1,'2026-12-12','fixture');
      INSERT INTO nimo_sketches(title,intention) VALUES('Canopy studies','Compare the shape from the path and the nook');
      INSERT INTO nimo_sketches(title,intention,status,stroke_count) VALUES('Early shadow','Draw the long shadow on the path','finished',1);
      INSERT INTO nimo_projects(title,objective,next_step) VALUES('Canopy studies','Compare the shapes of familiar trees at three places in the garden','Review the loose curves and choose which view to draw next');
      INSERT INTO world_food_inventory(fruit) VALUES('amber'),('blue'),('red');
      INSERT INTO events(kind,action,content) VALUES('thought','THINK','Compare how much of the canopy is visible from the edge of the path before committing to a composition.');
      INSERT INTO object_notes(object_id,label,note) VALUES('tree_004','Amber tree','A compact canopy; a place to compare the view along the path.');
      INSERT INTO documents(path,content) VALUES('canopy.txt','An outline for the study'),('intervals.txt','Notes on drawing');`);
    const mock=t.mock.method(globalThis,"fetch",async (_url,init)=>{
      const p=JSON.parse(init.body);
      snapshots.push(p);
      const options=integrated?p.tools[0].parameters.properties.now.anyOf.flatMap(x=>x.properties.choice?.anyOf?.flatMap(v=>v.properties.action.enum)??x.properties.action.enum):p.tools.map(x=>x.name);
      for(const action of integrated?["sketch","eat","project","search_memory","update_intention"]:["draw_strokes","review_sketch","eat_item","update_project","search_memory","update_intention"])assert.ok(options.includes(action),action);
      return integrated?call("decide_turn",{now:{action:"remember",text:"Noted.",intentDisposition:"keep"},next:[]}):remember();
    });
    assert.equal((await tick({...env,INTENTION_PROGRESS:"true",STRUCTURED_THINKING:"true",REFLECTION_COMMITMENTS:"true",
      SOCIAL_DRAFTS_ENABLED:"true",DISCOVERY_MARKER_ENABLED:"true",...(integrated?{INTEGRATED_ACTION_QUEUE:"true"}:{})},true)).status,"ok");
    mock.mock.restore();
    sqlite.close();
  }
  if(process.env.NIMO_QUEUE_PAYLOAD_SAMPLE){
    const {writeFileSync}=await import("node:fs");
    writeFileSync(process.env.NIMO_QUEUE_PAYLOAD_SAMPLE+".full",JSON.stringify(snapshots));
  }
});
