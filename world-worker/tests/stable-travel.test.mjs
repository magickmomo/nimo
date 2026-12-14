import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const {tick}=await loadWorldWorker();
const ask={action:"ask_oracle",question:"Why do leaves change colour?"};
const draft={action:"write_code_draft",slug:"garden",readme:"A garden.",indexHtml:"<p>Garden</p>",stylesheet:null,script:null};
const harvest={action:"harvest_crop",plotId:"plot_001"};
const buy={action:"buy_item",itemId:"carrot_seeds"};
const fruit={action:"pick_fruit",treeId:"tree_001"};
const ripe="UPDATE garden_plots SET planted_at=0,watered_at=0 WHERE id='plot_001'";
const inspected="UPDATE vending_state SET inspected_at=CURRENT_TIMESTAMP";
const known="UPDATE world_food_trees SET last_seen_stock=1,stock=1 WHERE id='tree_001'";
const full="INSERT INTO world_food_inventory(fruit) VALUES "+Array(9).fill("('red')").join(",");
const state=db=>JSON.parse(db.prepare("SELECT state FROM world").get().state);
function setup(t,choice,sql="",enabled=true,inventoryVerbs=false,next=[]){
  const {DB,sqlite}=isolatedWorld();
  t.after(()=>sqlite.close());
  sqlite.exec("UPDATE world_position SET x=4,y=4; UPDATE vending_state SET coins=20; UPDATE world_settings SET hunger_rate=0; "+sql);
  const env={DB,OPENAI_API_KEY:"offline",STABLE_TRAVEL_PILOT:String(enabled),
    ACTION_SEQUENCES:"true",INTEGRATED_ACTION_QUEUE:"true",FAST_ACTION_QUEUE:"true",
    INTENTION_PROGRESS:"true",EVIDENCE_IDS_IN_CONTEXT:"true",STRUCTURED_THINKING:"true",
    REFLECTION_COMMITMENTS:"true",REFLECTION_FOLLOW_THROUGH:"true",COMPACT_CONTEXT:"true",
    STABLE_INVENTORY_VERBS_EXPERIMENT:String(inventoryVerbs),
    TERMINAL_ENABLED:"true",WORKSHOP_WRITER:{fetch:async()=>Response.json({status:"saved"})}};
  const requests=[];
  t.mock.method(globalThis,"fetch",async(_url,init)=>{
    const req=JSON.parse(init.body);
    requests.push(req);
    const visitor=req.tools[0].name==="reply";
    const now=choice&&requests.length===1?{choice,goal:null,intentDisposition:"keep"}
      :{action:"remember",text:"A garden",intentDisposition:"keep"};
    const args=visitor?{text:"Hi",replyIntent:null,intentDisposition:"keep"}:{now,next:requests.length===1?next:[]};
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
    assert.deepEqual(requests[1].tools,requests[0].tools);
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
    assert.equal(JSON.stringify(requests[0].tools)===JSON.stringify(requests[1].tools),enabled);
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

const carried="INSERT INTO world_food_inventory(fruit) VALUES ('red'),('amber');";
function requestContext(req){
  const start=req.input.lastIndexOf("\n\n{");
  assert.ok(start>=0);
  return JSON.parse(req.input.slice(start+2));
}
test("generic meal uses the same canonical event and consumes the same item",async t=>{
  async function run(caseTest,generic){
    const {env,sqlite,requests}=setup(caseTest,generic?{action:"eat",itemId:"fruit:red"}:{action:"eat_fruit",fruit:"red"},
      carried+"UPDATE world SET state=json_set(state,'$.emotions.hunger',0.5)",true,generic);
    env.ACTION_OUTCOME_RECALL="meals";
    assert.equal((await tick(env,true)).status,"ok");
    const used=sqlite.prepare("SELECT fruit FROM world_food_inventory ORDER BY id").all();
    assert.deepEqual(used.map(row=>row.fruit),["amber"]);
    const effects=sqlite.prepare("SELECT action,content FROM events WHERE action LIKE 'EAT%' ORDER BY id").all();
    assert.ok(effects.length);
    if(generic){
      const raw=JSON.stringify(requests[0].tools);
      assert.doesNotMatch(raw,/"(?:eat_fruit|eat_item|discard_fruit|discard_wildflower)"/);
      assert.deepEqual(new Set(requestContext(requests[0]).availability.inventory.eat),new Set(["fruit:red","fruit:amber"]));
    }
    return effects.map(row=>[row.action,row.content]);
  }
  let control;
  await t.test("control",async st=>{control=await run(st,false)});
  await t.test("generic",async st=>{assert.deepEqual(await run(st,true),control)});
});

test("generic discard stays canonical in the validated persisted queue",async t=>{
  const {env,sqlite,requests}=setup(t,{action:"discard",itemId:"fruit:red"},carried,true,true,
    [{action:"eat",target:"fruit:amber",seed:null}]);
  assert.equal((await tick(env,true)).status,"ok");
  assert.deepEqual(state(sqlite).actionSequence.remaining,[{name:"eat_fruit",fruit:"amber"}]);
  assert.equal((await tick(env,true)).status,"ok");
  assert.equal(sqlite.prepare("SELECT count(*) n FROM world_food_inventory").get().n,0);
  assert.equal(requests.length,1);
});

test("generic unavailable item never mutates inventory",async t=>{
  const {env,sqlite}=setup(t,{action:"discard",itemId:"fruit:blue"},carried,true,true);
  assert.equal((await tick(env,true)).status,"model_error");
  assert.equal(sqlite.prepare("SELECT count(*) n FROM world_food_inventory").get().n,2);
});

for(const generic of [false,true])test("catalogue stability and token profile, generic="+generic,async t=>{
  const {env,sqlite,requests}=setup(t,null,"",true,generic);
  for(const sql of ["",fuller+";"+carried]){
    sqlite.exec(sql);
    assert.equal((await tick(env,true)).status,"ok");
  }
  assert.deepEqual(requests[0].tools,requests[1].tools);
  if(generic){
    assert.deepEqual(requestContext(requests[0]).availability.inventory.eat,[]);
    assert.ok(requestContext(requests[1]).availability.inventory.eat.includes("fruit:red"));
  }
  if(process.env.NIMO_PROFILE_TOOLS){
    const {getEncoding}=await import("js-tiktoken");
    const enc=getEncoding("o200k_base");
    for(const req of requests){
      const tokens=enc.encode(JSON.stringify(req)).length;
      console.log("PROFILE matched",generic,tokens,Buffer.byteLength(JSON.stringify(req)));
      assert.ok(tokens<=6000);
    }
  }
});
