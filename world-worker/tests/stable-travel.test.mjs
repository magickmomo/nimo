import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const {tick}=await loadWorldWorker();
const ask={action:"ask_oracle",question:"Why do leaves change colour?"};
const draft={action:"write_code_draft",slug:"garden",readme:"A garden.",indexHtml:"<p>Garden</p>",stylesheet:null,script:null};
const travelVariant=req=>req.tools[0]?.parameters.properties.now?.anyOf.find(v=>
  v.properties.choice?.anyOf.length===1&&v.properties.choice.anyOf[0].properties.action.enum[0]==="travel_to_object");
const stableSchema=req=>{
  const tools=structuredClone(req.tools);
  if(travelVariant(req))tools[0].parameters.properties.now.anyOf.pop();
  return tools;
};
const harvest={action:"harvest_crop",plotId:"plot_001"};
const buy={action:"buy_item",itemId:"carrot_seeds"};
const fruit={action:"pick_fruit",treeId:"tree_001"};
const ripe="UPDATE garden_plots SET planted_at=0,watered_at=0 WHERE id='plot_001'";
const inspected="UPDATE vending_state SET inspected_at=CURRENT_TIMESTAMP";
const known="UPDATE world_food_trees SET last_seen_stock=1,stock=1 WHERE id='tree_001'";
const full="INSERT INTO world_food_inventory(fruit) VALUES "+Array(9).fill("('red')").join(",");
const state=db=>JSON.parse(db.prepare("SELECT state FROM world").get().state);
function setup(t,choice,sql="",enabled=true){
  const {DB,sqlite}=isolatedWorld();
  t.after(()=>sqlite.close());
  sqlite.exec("UPDATE world_position SET x=4,y=4; UPDATE vending_state SET coins=20; UPDATE world_settings SET hunger_rate=0; "+sql);
  const env={DB,OPENAI_API_KEY:"offline",STABLE_TRAVEL_PILOT:String(enabled),
    ACTION_SEQUENCES:"true",INTEGRATED_ACTION_QUEUE:"true",FAST_ACTION_QUEUE:"true",
    INTENTION_PROGRESS:"true",EVIDENCE_IDS_IN_CONTEXT:"true",STRUCTURED_THINKING:"true",
    REFLECTION_COMMITMENTS:"true",REFLECTION_FOLLOW_THROUGH:"true",COMPACT_CONTEXT:"true",
    TERMINAL_ENABLED:"true",WORKSHOP_WRITER:{fetch:async()=>Response.json({status:"saved"})}};
  const requests=[];
  t.mock.method(globalThis,"fetch",async(_url,init)=>{
    const req=JSON.parse(init.body);
    requests.push(req);
    const visitor=req.tools[0].name==="reply";
    const now=choice&&requests.length===1?{choice,goal:null,intentDisposition:"keep"}
      :{action:"remember",text:"A garden",intentDisposition:"keep"};
    const args=visitor?{text:"Hi",replyIntent:null,intentDisposition:"keep"}:{now,next:[]};
    return Response.json({output:[{type:"function_call",name:visitor?"reply":"decide_turn",arguments:JSON.stringify(args)}],
      usage:{input_tokens:3900,output_tokens:60,input_tokens_details:{cached_tokens:1200}}});
  });
  return {sqlite,env,requests};
}
for(const [choice,sql,outcome] of [[ask,"","ORACLE_ASK"],[draft,"","TERMINAL_DRAFT_SAVED"],
  [buy,inspected,"PURCHASE_OK"],[harvest,ripe,"HARVEST"],[fruit,known,"PICK_OK"]]){
  test("travel preserves "+choice.action+" and executes only once",async t=>{
    const {sqlite,env,requests}=setup(t,choice,sql);
    assert.match((await tick(env,true)).toolOutcome,/TRAVEL OK/);
    const {remaining}=state(sqlite).actionSequence;
    assert.equal(remaining.length,1);
    assert.equal(remaining[0].name,choice.action);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM events WHERE action='TRAVEL_FOR_ACTION'").get().n,1);
    assert.equal((await tick(env,true)).status,"ok");
    assert.equal(state(sqlite).actionSequence,undefined);
    assert.equal(requests.length,1);
    assert.ok(sqlite.prepare("SELECT 1 FROM events WHERE action LIKE ?").get(outcome+"%"),outcome);
    await tick(env,true);
    assert.deepEqual(stableSchema(requests[1]),stableSchema(requests[0]));
  });
}
for(const [choice,sql] of [[harvest,ripe+";"+full],[buy,inspected+";UPDATE vending_state SET coins=0"],[fruit,known+";"+full],
  [ask,"INSERT INTO oracle_queries(question) VALUES ('Busy')"],[harvest,""],[fruit,""],[buy,""]]){
  test("missing preconditions prevent remote "+choice.action+" "+sql.slice(-15),async t=>{
    const {env,sqlite}=setup(t,choice,sql);
    assert.equal((await tick(env,true)).status,"model_error");
    assert.equal(state(sqlite).actionSequence,undefined);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM events WHERE action='TRAVEL_OK'").get().n,0);
  });
}
for(const [reason,sql] of Object.entries({
  visitor:"INSERT INTO events(kind,content,action) VALUES('visitor','Hello','MESSAGE')",
  critical:"UPDATE world SET state=json_set(state,'$.emotions.hunger',1)",
  changed:"UPDATE vending_state SET coins=0",
  disabled:"",
})){
  test("queued purchase interrupted when "+reason,async t=>{
    const {sqlite,env}=setup(t,buy,inspected);
    await tick(env,true);
    assert.ok(state(sqlite).actionSequence);
    sqlite.exec(sql);
    if(reason==="disabled")env.STABLE_TRAVEL_PILOT="false";
    await tick(env,true);
    assert.equal(state(sqlite).actionSequence,undefined);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM events WHERE action='PURCHASE_OK'").get().n,0);
  });
}

const fuller=`UPDATE world SET state=json_set(state,'$.currentGoal','Draw a map of the garden');
  UPDATE world_position SET x=7,y=4;
  UPDATE vending_state SET inspected_at=CURRENT_TIMESTAMP;
  INSERT INTO nimo_sketchbook VALUES(1,'2026-12-12','fixture');
  INSERT INTO nimo_sketches(title,intention) VALUES ('Garden map','Draw the paths');
  INSERT INTO nimo_projects(title,objective,next_step) VALUES ('Map','Draw a garden map','Visit the well');
  INSERT INTO events(kind,action,content) VALUES ('thought','THINK','How do the paths connect?');
  INSERT INTO garden_inventory(kind) VALUES ('watering_can'),('carrot_seeds'),('carrot');
  UPDATE world_food_trees SET last_seen_stock=1,seen_fruit=fruit,last_inspected_at=CURRENT_TIMESTAMP;
  UPDATE garden_plots SET planted_at=0,watered_at=0;`;

for(const enabled of [false,true]){
  test("matched empty and fuller contexts with pilot "+enabled,async t=>{
    const {sqlite,env,requests}=setup(t,null,"",enabled);
    for(const sql of ["",fuller]){
      sqlite.exec(sql);
      assert.equal((await tick(env,true)).status,"ok");
    }
    assert.equal(JSON.stringify(stableSchema(requests[0]))===JSON.stringify(stableSchema(requests[1])),enabled);
    if(process.env.NIMO_PROFILE_TOOLS){
      const {getEncoding}=await import("js-tiktoken");
      const enc=getEncoding("o200k_base");
      for(const req of requests){
        const tokens=enc.encode(JSON.stringify(req)).length;
        console.log("PROFILE",enabled,tokens,Buffer.byteLength(JSON.stringify(req)));
        assert.ok(tokens<=6000);
      }
    }
  });
}

test("a paid decision releases one queue step before the next paid slot",async t=>{
  const at=Date.parse("2026-12-14T06:00:00Z");
  t.mock.timers.enable({apis:["Date"],now:at});
  const {env,sqlite,requests}=setup(t,ask);
  env.API_BUDGET_ENABLED="true";
  env.ORACLE_DAILY_LIMIT_MICROPOUNDS="100000";
  sqlite.exec("UPDATE world SET next_tick='2026-12-14T05:59:00Z',state=json_set(state,'$.lastTick','2026-12-14T05:59:00Z')");
  assert.equal((await tick(env)).status,"ok");
  t.mock.timers.tick(5000);
  assert.equal((await tick(env)).status,"ok");
  assert.equal(requests.length,1);
  t.mock.timers.tick(114000);
  assert.equal((await tick(env)).status,"not_due");
  t.mock.timers.tick(1000);
  assert.equal((await tick(env)).status,"ok");
  assert.equal(requests.length,2);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM api_budget_calls WHERE status='settled' AND charged=390").get().n,2);
});

test("settled costs include paid rejections and distinguish inserted steps",async()=>{
  const {summarizePilot}=await import("../scripts/pilot-summary.mjs");
  const events=[
    ["NIMO_PILOT_RESERVATION",{id:"1"}],
    ["NIMO_PILOT_CHARGE",{id:"1",chargedMicropounds:400,input:4000,cached:1500,status:"settled"}],
    ["NIMO_PILOT_STEP",{action:"travel_to_object",accepted:true,insertedTravel:true}],
    ["NIMO_PILOT_STEP",{action:"ask_oracle",accepted:true,queued:true}],
    ["NIMO_PILOT_CHARGE",{id:"2",chargedMicropounds:600,input:4000,cached:0,status:"settled"}],
    ["NIMO_PILOT_REJECTION",{}],
  ];
  const result=summarizePilot(events);
  assert.equal(result.pencePerAcceptedStep,0.05);
  assert.equal(result.penceExcludingInsertedSteps,0.1);
  assert.equal(result.rejectionRate,0.5);
  assert.equal(result.cacheHitFraction,0.5);
  events.push(["NIMO_PILOT_RESERVATION",{id:"3"}]);
  assert.equal(summarizePilot(events).pencePerAcceptedStep,null);
});

const privateDiagnosticText="PRIVATE_FIRST_STEP_VALUE_MUST_NOT_APPEAR";
for(const [label,choice,sql,expected] of [
  ["unavailable action",{...ask,question:privateDiagnosticText},"INSERT INTO oracle_queries(question) VALUES ('Busy')",
    {problem:"action_unavailable",attemptedAction:"ask_oracle"}],
  ["unavailable target",{...fruit,treeId:privateDiagnosticText},known,
    {problem:"enum_mismatch",attemptedAction:"pick_fruit",field:"treeId",offeredValueCount:1}],
  ["unrecognized action",{action:privateDiagnosticText},"",
    {problem:"action_unavailable",attemptedAction:"unknown"}],
  ["argument shape",{...fruit,extra:privateDiagnosticText},known,
    {problem:"argument_shape",attemptedAction:"pick_fruit"}],
]){
  test("first-step diagnostic records "+label+" without private values",async t=>{
    const {sqlite,env,requests}=setup(t,choice,sql);
    const output=t.mock.method(console,"log",()=>{});
    env.SOCIAL_DRAFTS_ENABLED="true";
    assert.equal((await tick(env,true)).status,"model_error");
    assert.equal(requests.length,1);
    const row=sqlite.prepare("SELECT result,metadata FROM action_trace WHERE kind='decide'").get();
    const now=JSON.parse(row.metadata);
    const rejection=output.mock.calls.find(c=>c.arguments[0]==="NIMO_PILOT_REJECTION");
    assert.ok(rejection);
    const logged=JSON.parse(rejection.arguments[1]);
    const reasonCode=label==="argument shape"?"plan_step_invalid":"plan_first_step_unavailable";
    for(const [key,value] of Object.entries({rejectionStage:"queue_first_step",reasonCode,...expected})){
      assert.equal(now[key],value,key+" in trace");
      assert.equal(logged[key],value,key+" in worker log");
    }
    assert.ok(!JSON.stringify({row,logged}).includes(privateDiagnosticText));
    const error=sqlite.prepare("SELECT content FROM events WHERE action='ERROR'").get().content;
    assert.ok(!error.includes(privateDiagnosticText));
    assert.ok(!error.includes("queue_first_step"));
    assert.equal(state(sqlite).actionSequence,undefined);
  });
}

test("pilot constrains direct travel to the live menu and moves to a valid destination",async t=>{
  const {sqlite,env,requests}=setup(t,{action:"travel_to_object",objectId:"oracle_001"});
  const result=await tick(env,true);
  assert.equal(result.status,"ok");
  assert.match(result.toolOutcome,/beside oracle_001/);
  const now=requests[0].tools[0].parameters.properties.now.anyOf;
  const variant=travelVariant(requests[0]);
  assert.equal(now.at(-1),variant);
  const [choice]=variant.properties.choice.anyOf;
  const targets=choice.properties.objectId.enum;
  assert.ok(targets.includes("oracle_001"));
  assert.ok(!targets.includes("not_a_landmark"));
  assert.ok(!now[0].properties.choice.anyOf.some(v=>v.properties.action.enum[0]==="travel_to_object"));
  assert.ok(sqlite.prepare("SELECT 1 FROM events WHERE action='TRAVEL_OK' LIMIT 1").get());
});

test("pilot still rejects an invalid direct travel ID without moving",async t=>{
  const {sqlite,env,requests}=setup(t,{action:"travel_to_object",objectId:"not_a_landmark"});
  assert.equal((await tick(env,true)).status,"model_error");
  const {metadata}=sqlite.prepare("SELECT metadata FROM action_trace WHERE kind='decide'").get();
  const {attemptedAction,problem,field,offeredValueCount}=JSON.parse(metadata);
  assert.deepEqual({attemptedAction,problem,field},{attemptedAction:"travel_to_object",problem:"enum_mismatch",field:"objectId"});
  const targets=travelVariant(requests[0]).properties.choice.anyOf[0].properties.objectId.enum;
  assert.equal(offeredValueCount,targets.length);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE action='TRAVEL_OK'").get().n,0);
});

const fullPrompt=process.env.TRIAL_DRAFT
  ? (await import("node:fs")).readFileSync(process.env.TRIAL_DRAFT,"utf8")
  : "You are Nimo. The persistent garden is your home.";
const liveTargets=req=>JSON.parse(req.input[2].content).availability.travelObjectIds;

test("explicit boundary follows the full stable prefix across world and review changes",async t=>{
  const {sqlite,env,requests}=setup(t,null);
  env.EXPERIMENT_WORLD_PROMPT=fullPrompt;
  await tick(env,true);
  sqlite.exec(fuller);
  await tick(env,true);
  env.EXPERIMENT_GOAL_REVIEW="true";
  sqlite.exec("DELETE FROM events WHERE action='THINK'");
  await tick(env,true);
  assert.equal(requests.length,3);
  const [a,b,c]=requests;
  assert.notDeepEqual(liveTargets(a),liveTargets(b));
  assert.notEqual(a.input[2].content,b.input[2].content);
  assert.notEqual(b.input[1].content,c.input[1].content);
  for(const req of requests) {
    assert.equal(JSON.stringify(req.tools),JSON.stringify(a.tools));
    assert.deepEqual(req.input[0],a.input[0]);
    assert.deepEqual(req.prompt_cache_options,{mode:"explicit"});
    assert.deepEqual(req.input[0].content[0].prompt_cache_breakpoint,{mode:"explicit",ttl:"30m"});
    assert.match(req.input[1].content,/availability.travelObjectIds/);
    assert.equal(req.input[2].role,"user");
    assert.ok(req.input[0].content[0].text.startsWith(fullPrompt.trim()));
  }
});

for(const [id,valid] of [["oracle_001",true],["not_a_landmark",false]]) {
  test("fixed schema runtime travel validation checks "+id,async t=>{
    const {sqlite,env,requests}=setup(t,{action:"travel_to_object",objectId:id});
    env.EXPERIMENT_WORLD_PROMPT=fullPrompt;
    assert.equal((await tick(env,true)).status,valid?"ok":"model_error");
    assert.equal(liveTargets(requests[0]).includes(id),valid);
    assert.deepEqual(travelVariant(requests[0]).properties.choice.anyOf[0].properties.objectId,{type:"string"});
    assert.equal(Boolean(sqlite.prepare("SELECT 1 FROM events WHERE action='TRAVEL_OK'").get()),valid);
    if(!valid){
      const {metadata}=sqlite.prepare("SELECT metadata FROM action_trace WHERE kind='decide'").get();
      const {attemptedAction,problem,field}=JSON.parse(metadata);
      assert.deepEqual({attemptedAction,problem,field},{attemptedAction:"travel_to_object",problem:"enum_mismatch",field:"objectId"});
    }
  });
}
