import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const payloadContext=request=>JSON.parse(request.input.split("\n\n",3)[1]);
const result=(name,args)=>Response.json({output:[{type:"function_call",name,arguments:JSON.stringify(args)}]});
const env=(DB,enabled=true)=>({DB,OPENAI_API_KEY:"offline",STRUCTURED_THINKING:"true",INTENTION_PROGRESS:String(enabled)});
const update=(operation,goal,reason,evidenceEventIds=[])=>({operation,goal,reason,evidenceEventIds});

test("E02 adds only the progress context and a voluntary tool",async t=>{
  const {tick}=await loadWorldWorker();
  const payloads=[];
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    payloads.push(JSON.parse(init.body));
    return result("think",{purpose:"reflection",assessment:"Look around.",nextStep:null,evidenceEventIds:[],intentDisposition:"keep"});
  });
  for(const enabled of [false,true]){
    const {DB,sqlite}=isolatedWorld();
    sqlite.exec("UPDATE events SET created_at='2026-11-27T08:00:00Z'");
    assert.equal((await tick(env(DB,enabled),true)).action,"THINK");
  }
  const [control,experiment]=payloads;
  const {intentionProgress,...context}=payloadContext(experiment);
  assert.deepEqual(context,payloadContext(control));
  assert.deepEqual(intentionProgress,{goal:null,since:null,lastTransition:null,attempts:[],progressSignals:{},familiarExplorationAttempts:0});
  assert.deepEqual(experiment.tools.filter(tool=>tool.name!=="update_intention"),control.tools);
  const {input:_a,tools:_b,...cfg}=control;
  const {input:_c,tools:_d,...candidateCfg}=experiment;
  assert.deepEqual(cfg,candidateCfg);
});

test("reports verified arrivals and can voluntarily revise, complete, or abandon",async t=>{
  const {DB,sqlite}=isolatedWorld();
  const {tick}=await loadWorldWorker();
  let fn="update_intention", args=update("set","Reach a nearby tile","Explore a new position.");
  const contexts=[];
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    contexts.push(payloadContext(JSON.parse(init.body)));
    return result(fn,args);
  });
  const run=()=>tick(env(DB),true);
  assert.equal((await run()).status,"ok");
  fn="travel_to"; args={x:6,y:5,goal:null,intentDisposition:"keep"};
  assert.equal((await run()).status,"ok");
  const getState=()=>JSON.parse(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state);
  const arrived=getState().intentionProgress.attempts[0];
  assert.equal(arrived.status,"observed");
  assert.equal(arrived.effect.destination,"first_visit");
  assert.equal(sqlite.prepare("SELECT action FROM events WHERE id=?").get(arrived.eventId).action,"TRAVEL_OK");
  fn="update_intention";args=update("revise","Explore the adjacent terrain","The previous move established a new location.");
  assert.equal((await run()).status,"ok");
  const observed=contexts.at(-1).intentionProgress.attempts[0];
  assert.equal(observed.status,"observed");
  assert.match(observed.outcome,/arrived at \(6, 5\)/);
  assert.equal(observed.forCurrentIntention,true);
  args=update("complete",null,"Arrival evidence is present.",[999999]);
  assert.equal((await run()).status,"model_error");
  args=update("complete",null,"Arrival evidence is present.",[observed.eventId]);
  assert.equal((await run()).status,"ok");
  assert.equal(contexts.at(-1).intentionProgress.attempts[0].forCurrentIntention,false);
  assert.equal(getState().currentGoal,null);
  args=update("set","Try a different activity","I can choose a direction later.");
  await run();
  args=update("abandon",null,"This aim is no longer wanted.");
  await run();
  assert.equal(getState().currentGoal,null);
  assert.equal(getState().intentionProgress.lastTransition.operation,"abandon");
});

test("advertises only goal operations and verified outcomes that can pass validation",async t=>{
  const {DB,sqlite}=isolatedWorld();
  t.after(()=>sqlite.close());
  const {tick}=await loadWorldWorker();
  const insert=sqlite.prepare("INSERT INTO events(kind,action,content) VALUES(?,?,?)");
  const old=Number(insert.run("tool","TRAVEL_OK","TRAVEL OK: arrived at (4, 4) after 2 steps").lastInsertRowid);
  for(let i=0;i<5;i++)insert.run("thought","OBSERVE","Ordinary observation.");
  let args=update("set","Make a garden drawing","The garden gives me a subject.");
  const schemas=[];
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    const request=JSON.parse(init.body);
    schemas.push(request.tools.find(t=>t.name==="update_intention").parameters.properties);
    return result("update_intention",args);
  });
  const run=()=>tick(env(DB),true);
  assert.equal((await run()).status,"ok");
  assert.deepEqual(schemas[0].operation.enum,["set"]);
  assert.equal(schemas[0].goal.type,"string");
  assert.equal(schemas[0].evidenceEventIds.maxItems,0);

  args=update("revise","Draw the bench","A simpler subject.");
  assert.equal((await run()).status,"ok");
  assert.deepEqual(schemas[1].operation.enum,["revise","abandon"]);
  assert.equal(schemas[1].evidenceEventIds.maxItems,0);

  const outcome=Number(insert.run("tool","TRAVEL_OK","TRAVEL OK: arrived at (6, 5) after 2 steps").lastInsertRowid);
  const observation=Number(insert.run("thought","OBSERVE","Not evidence of an outcome.").lastInsertRowid);
  args=update("complete",null,"I reached the spot.",[old,observation]);
  assert.equal((await run()).status,"model_error");
  assert.deepEqual(schemas[2].operation.enum,["revise","abandon","complete"]);
  assert.deepEqual(schemas[2].evidenceEventIds.items.enum,[outcome]);
  assert.equal(schemas[2].evidenceEventIds.maxItems,1);

  args=update("complete",null,"I reached the spot.",[outcome]);
  assert.equal((await run()).status,"ok");
  assert.equal(JSON.parse(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state).currentGoal,null);
});

test("recent attempts stay bounded and label failed and unchanged outcomes",async t=>{
  const {DB,sqlite}=isolatedWorld();
  const {tick}=await loadWorldWorker();
  // Start beside an inspectable tree and make one unambiguous failed movement.
  sqlite.exec("UPDATE world_position SET x=4,y=2");
  let fn="travel_to", args={x:5,y:4,goal:"Inspect the same area",intentDisposition:"keep"};
  const inputs=[];
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    inputs.push(payloadContext(JSON.parse(init.body)));
    if(fn==="travel_to")sqlite.exec("UPDATE world_journey SET status='paused' WHERE id=1");
    return result(fn,args);
  });
  const run=()=>tick(env(DB),true);
  assert.equal((await run()).status,"ok");
  sqlite.exec("UPDATE world_journey SET status='idle' WHERE id=1");
  fn="inspect";args={direction:"north",goal:null,intentDisposition:"keep"};
  for(let i=0;i<7;i++)assert.equal((await run()).status,"ok");
  assert.equal(inputs[1].intentionProgress.attempts[0].status,"failed");
  const view=inputs.at(-1).intentionProgress;
  assert.equal(view.attempts.length,5);
  assert.equal(view.progressSignals.unchanged,5);
  assert.ok(view.attempts.every(a=>a.eventId>0&&a.forCurrentIntention));
});

test("an unverified intention reason stays in the journal but cannot echo in decisions",async t=>{
  const {DB,sqlite}=isolatedWorld();
  const {tick,default:worker}=await loadWorldWorker();
  const priorGoal="Observe the garden";
  const nextGoal="Restore fullness with carried amber";
  const reason="Fullness is critically low at 2%.";
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.emotions.hunger',0.02,'$.currentGoal',?) WHERE id=1").run(priorGoal);
  sqlite.exec("UPDATE world_settings SET hunger_rate=0 WHERE id=1");
  const eventId=Number(sqlite.prepare("INSERT INTO events(kind,action,content) VALUES('tool','EAT_OK',?)")
    .run("Ate amber fruit. Fullness 72% → 100% (+28 percentage points).").lastInsertRowid);
  let fn="update_intention",args=update("revise",nextGoal,reason,[eventId]);
  const inputs=[];
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    inputs.push(payloadContext(JSON.parse(init.body)));
    return result(fn,args);
  });
  assert.equal((await tick(env(DB),true)).status,"ok");
  const journal=sqlite.prepare("SELECT id,kind,action,content FROM events WHERE content=?").get(reason);
  assert.equal(journal.kind,"thought");
  assert.equal(journal.content,reason);
  // Compatibility with previously recorded plain Observe entries.
  sqlite.prepare("INSERT INTO events(kind,action,content) VALUES('thought','OBSERVE',?)").run("I can still choose.");
  fn="remember";args={text:"Keep the previous outcome in mind.",intentDisposition:"keep"};

  const check=(ctx)=>{
    assert.equal(ctx.needsPercent.fullness,98);
    assert.equal(ctx.currentIntention,nextGoal);
    assert.equal(ctx.intentionProgress.lastTransition.operation,"revise");
    assert.deepEqual(ctx.intentionProgress.lastTransition.evidenceEventIds,[eventId]);
    assert.ok(ctx.recentExperiences.some(e=>e.id===eventId&&e.action==="EAT_OK"));
    assert.ok(!JSON.stringify(ctx).includes(reason));
  };
  assert.equal((await tick(env(DB),true)).status,"ok");
  check(inputs.at(-1));
  assert.equal(journal.action,"INTENTION_UPDATE");
  const response=await worker.fetch(new Request("https://world.local/journal?window=all",
    {headers:{Authorization:"Bearer journal-test"}}),{DB,WORLD_INTERNAL_SECRET:"journal-test"},{});
  assert.equal(response.status,200);
  const publicRows=(await response.json()).events;
  const exposed=publicRows.find(e=>e.id===journal.id);
  assert.equal(exposed.action,"OBSERVE");
  assert.equal(exposed.displayLabel,"Goal updated");
  const plain=publicRows.find(e=>e.content==="I can still choose.");
  assert.equal(plain.action,"OBSERVE");
  assert.equal(plain.displayLabel,undefined);
  assert.equal(exposed.content,reason);

  // Existing saves labelled the rationale as a normal thought/OBSERVE.
  sqlite.prepare("UPDATE events SET action='OBSERVE' WHERE id=?").run(journal.id);
  assert.equal((await tick(env(DB),true)).status,"ok");
  check(inputs.at(-1));
  assert.ok(inputs.at(-1).recentExperiences.some(e=>e.content==="I can still choose."));
});

test("decision context describes measured meals in words without changing stored outcomes",async t=>{
  const {DB,sqlite}=isolatedWorld();
  const {tick}=await loadWorldWorker();
  const meals=[
    ["Ate red fruit. Fullness 40.91% → 22.91% (-18 percentage points).","Red fruit lowered fullness by 18 points.",40.91,22.91,false],
    ["Ate amber fruit. Fullness 90% → 100% (+10 percentage points). The meter reached a boundary; the underlying change may be larger.","Amber fruit raised fullness by 10 points to 100%.",90,100,true],
    ["Ate blue fruit. Fullness 22.91% → 22.91% (0 percentage points).","Fullness stayed at 22.91% after eating blue fruit.",22.91,22.91,false],
  ];
  const insert=sqlite.prepare("INSERT INTO events(kind,action,content) VALUES('tool','EAT_OK',?)");
  const attempts=meals.map(([raw,,before,after,boundaryLimited])=>({
    tick:1,action:"eat_fruit",status:"observed",eventId:Number(insert.run(raw).lastInsertRowid),
    outcome:raw,intentionSince:1,effect:{kind:"fullness",before,after,boundaryLimited}
  }));
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal','Explore the garden','$.intentionProgress',json(?)) WHERE id=1")
    .run(JSON.stringify({since:1,attempts,lastTransition:null}));
  const inputs=[];
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    inputs.push(payloadContext(JSON.parse(init.body)));
    return result("remember",{text:"I can still choose.",intentDisposition:"keep"});
  });
  assert.equal((await tick(env(DB),true)).status,"ok");
  const ctx=inputs[0];
  for(const [index,[raw,expected]] of meals.entries()){
    const saved=attempts[index];
    assert.equal(ctx.recentExperiences.find(e=>e.id===saved.eventId).content,expected);
    assert.equal(ctx.intentionProgress.attempts[index].outcome,expected);
    assert.deepEqual(ctx.intentionProgress.attempts[index].effect,saved.effect);
    assert.equal(sqlite.prepare("SELECT content FROM events WHERE id=?").get(saved.eventId).content,raw);
  }
});
