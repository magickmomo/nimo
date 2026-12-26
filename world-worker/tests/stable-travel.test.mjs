import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const {tick}=await loadWorldWorker();
const ask={action:"ask",target:"oracle",question:"Why do leaves change colour?"};
const draft={action:"write_code_draft",slug:"garden",readme:"A garden.",indexHtml:"<p>Garden</p>",stylesheet:null,script:null};
const variants=req=>req.tools[0].parameters.properties.now.anyOf.flatMap(v=>v.properties.choice?.anyOf??[]);
const travelVariant=req=>variants(req).find(v=>v.properties.action.enum.includes("travel")&&v.properties.kind?.enum.includes("object"));
const travelRefs=req=>Object.fromEntries((JSON.parse(req.input.split("\n\n")[1]).availability.availableHere.find(x=>x.action==="travel"&&x.kind==="object")?.target??"").split(" ").filter(Boolean).map(x=>x.split("=")));
const harvest={action:"harvest",target:"plot_001"};
const buy={action:"buy",target:"carrot_seeds"};
const fruit={action:"collect",kind:"fruit",target:"tree_001"};
const receiptNames={ask:"ask_oracle",harvest:"harvest_crop",buy:"buy_item",collect:"pick_fruit",write_code_draft:"write_code_draft"};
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
    const chosen=choice?.action==="travel"?{...choice,target:Number(Object.keys(travelRefs(req)).find(k=>travelRefs(req)[k]===choice.target))||99999}:choice;
    const now=choice&&requests.length===1?{choice:chosen,goal:null,intentDisposition:"keep"}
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
    assert.equal(remaining[0].name,receiptNames[choice.action]);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM events WHERE action='TRAVEL_FOR_ACTION'").get().n,1);
    assert.equal((await tick(env,true)).status,"ok");
    assert.equal(state(sqlite).actionSequence,undefined);
    assert.equal(requests.length,1);
    assert.ok(sqlite.prepare("SELECT 1 FROM events WHERE action LIKE ?").get(outcome+"%"),outcome);
    await tick(env,true);
    assert.ok(variants(requests[1]).length);
    assert.ok(!JSON.stringify(requests[1].tools).includes('"action":{"type":"string","enum":["ask_oracle"]}'));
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
  ["unavailable target",{...fruit,target:privateDiagnosticText},known,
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
  const {sqlite,env,requests}=setup(t,{action:"travel",kind:"object",target:"oracle_001"});
  const result=await tick(env,true);
  assert.equal(result.status,"ok");
  assert.match(result.toolOutcome,/beside oracle_001/);
  const refs=travelRefs(requests[0]);
  assert.ok(Object.values(refs).includes("oracle_001"));
  assert.deepEqual(travelVariant(requests[0]).properties.target.enum,Object.keys(refs).map(Number));
  assert.ok(sqlite.prepare("SELECT 1 FROM events WHERE action='TRAVEL_OK' LIMIT 1").get());
});

test("pilot still rejects an invalid direct travel ID without moving",async t=>{
  const {sqlite,env,requests}=setup(t,{action:"travel",kind:"object",target:"not_a_landmark"});
  assert.equal((await tick(env,true)).status,"model_error");
  const {metadata}=sqlite.prepare("SELECT metadata FROM action_trace WHERE kind='decide'").get();
  const {attemptedAction,problem,field,offeredValueCount}=JSON.parse(metadata);
  assert.deepEqual({attemptedAction,problem,field},{attemptedAction:"travel_to_object",problem:"enum_mismatch",field:"objectId"});
  const targets=travelVariant(requests[0]).properties.target.enum;
  assert.equal(offeredValueCount,targets.length);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE action='TRAVEL_OK'").get().n,0);
});
