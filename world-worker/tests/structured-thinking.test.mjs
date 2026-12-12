import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const args={purpose:"evaluation",assessment:"The observed fruit was picked.",nextStep:"Inspect the terrain.",evidenceEventIds:[2],intentDisposition:"keep"};
const response=(name,args)=>Response.json({output:[{type:"function_call",name,arguments:JSON.stringify(args)}]});
const context=request=>JSON.parse(request.input.split("\n\n",3)[1]);
const env=DB=>({DB,OPENAI_API_KEY:"offline",STRUCTURED_THINKING:"true"});

test("candidate changes only THINK in a matched first payload and keeps legacy text",async t=>{
  const {tick}=await loadWorldWorker();
  const payloads=[];
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    payloads.push(JSON.parse(init.body));
    return response("remember",{text:"Observe",intentDisposition:"keep"});
  });
  for(const enabled of [false,true]){
    const {DB,sqlite}=isolatedWorld();
    sqlite.exec(`UPDATE events SET created_at='2026-11-27T08:00:00Z';
      INSERT INTO events(id,created_at,kind,content,action)
      VALUES(2,'2026-11-27T08:00:00Z','thought','Legacy thought','THINK')`);
    assert.equal((await tick({...env(DB),STRUCTURED_THINKING:String(enabled)},true)).status,"ok");
  }
  const [control,candidate]=payloads;
  assert.deepEqual(context(control),context(candidate));
  assert.deepEqual(context(candidate).latestThinking,{id:2,text:"Legacy thought"});
  assert.deepEqual(control.tools.filter(tool=>tool.name!=="think"),candidate.tools.filter(tool=>tool.name!=="think"));
  const {input:_control,tools:_controlTools,...controlSettings}=control;
  const {input:_candidate,tools:_candidateTools,...candidateSettings}=candidate;
  assert.deepEqual(controlSettings,candidateSettings);
});

test("valid thought cites the sent request, persists, and appears after restart as advisory",async t=>{
  const {DB,sqlite}=isolatedWorld();
  const record=sqlite.prepare("INSERT INTO events(kind,content,action) VALUES(?,?,?)");
  record.run("tool","Picked a fruit.","PICK_OK");
  const first=await loadWorldWorker(), restarted=await loadWorldWorker();
  let calls=0;
  const inputs=[];
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    inputs.push(context(JSON.parse(init.body)));
    if(++calls===1){
      for(let i=0;i<5;i++)record.run("thought","Concurrent note","OBSERVE");
      return response("think",args);
    }
    return response("write_journal",{text:"A later journal entry.",intentDisposition:"keep"});
  });
  assert.equal((await first.tick(env(DB),true)).action,"THINK");
  const saved=sqlite.prepare("SELECT e.id,e.content,t.thought_json FROM events e JOIN structured_thoughts t ON t.event_id=e.id").get();
  assert.equal(saved.content,args.assessment);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM events WHERE action='INSPECT_OK'").get().n,0);
  assert.equal((await restarted.tick(env(DB),true)).action,"WRITE_JOURNAL");
  assert.deepEqual(inputs[1].latestThinking,{id:saved.id,...JSON.parse(saved.thought_json)});
  await restarted.tick(env(DB),true);
  assert.deepEqual(inputs[2].latestThinking.text,"A later journal entry.");
  assert.equal(calls,3);
});

test("invalid, duplicate, unverified and off-request evidence use existing model-error handling",async t=>{
  const {tick}=await loadWorldWorker();
  let supplied, calls=0;
  t.mock.method(globalThis,"fetch",async ()=>{
    calls++;
    return response("think",supplied);
  });
  const cases=[
    {evidenceEventIds:[2]}, {evidenceEventIds:[3,3]}, {evidenceEventIds:[999]},
    {assessment:"x".repeat(501)}, {nextStep:"x".repeat(201)}, {purpose:"invented"},
    {evidenceEventIds:[1]}, {goal:"Can the schema revise goals?"},
  ];
  for(const change of cases){
    const {DB,sqlite}=isolatedWorld();
    sqlite.exec(`INSERT INTO events(kind,content,action) VALUES('thought','Unverified thought','THINK'),('tool','A verified outcome','PICK_OK')`);
    supplied={...args,evidenceEventIds:[3],...change};
    assert.equal((await tick(env(DB),true)).status,"model_error");
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM structured_thoughts").get().n,0);
  }
  const {DB,sqlite}=isolatedWorld();
  sqlite.exec(`INSERT INTO events(kind,content,action) VALUES('tool','Old outcome','PICK_OK');
    INSERT INTO events(kind,content,action) VALUES('thought','Newer','OBSERVE'),('thought','Newer','OBSERVE'),('thought','Newer','OBSERVE'),('thought','Newer','OBSERVE')`);
  supplied=args;
  assert.equal((await tick(env(DB),true)).status,"model_error");
  for(const purpose of ["planning","evaluation","problem_solving","curiosity","reflection"]){
    const {DB}=isolatedWorld();
    supplied={...args,purpose,assessment:"a".repeat(500),nextStep:null,evidenceEventIds:[]};
    assert.equal((await tick(env(DB),true)).action,"THINK");
  }
  assert.equal(calls,cases.length+6);
});

test("model failures cannot crowd verified outcomes out of the next THINK request",async t=>{
  const {DB,sqlite}=isolatedWorld();
  t.after(()=>sqlite.close());
  const {tick}=await loadWorldWorker();
  sqlite.exec(`INSERT INTO events(id,kind,content,action) VALUES
    (9,'tool','Older observation','INSPECT_OK'),
    (10,'tool','Arrived beside the tree.','TRAVEL_OK'),
    (11,'tool','I picked an amber fruit.','PICK_OK'),
    (12,'tool','Ate an amber fruit.','EAT_OK'),
    (13,'thought','What stands out?','OBSERVE');`);
  const add=sqlite.prepare("INSERT INTO events(kind,content,action) VALUES('system',?,'ERROR')");
  // The 10 Dec live checkpoint saw 27 such rejections in an hour.
  // Model a worst case here: every one lands after the last verified outcome.
  const rejectedDecisions=27;
  for(let i=0;i<rejectedDecisions;i++)add.run("Decision failed: Model decision failed (private draft option was offered)");
  let payload,calls=0;
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    payload=JSON.parse(init.body);
    calls++;
    const upcoming=context(payload);
    assert.deepEqual(upcoming.recentExperiences.map(e=>e.id),[13,12,11,10]);
    const field=payload.tools.find(tool=>tool.name==="think").parameters.properties.evidenceEventIds;
    assert.deepEqual(field.items.enum,[12,11,10]);
    assert.equal(field.maxItems,3);
    return response("think",{...args,evidenceEventIds:[11]});
  });
  assert.equal((await tick({...env(DB),COMPACT_CONTEXT:"true",INTENTION_PROGRESS:"true",ACTION_SEQUENCES:"true",SOCIAL_DRAFTS_ENABLED:"true"},true)).action,"THINK");
  assert.equal(calls,1);
  const saved=sqlite.prepare("SELECT thought_json FROM structured_thoughts").get();
  assert.deepEqual(JSON.parse(saved.thought_json).evidenceEventIds,[11]);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM events WHERE kind='system' AND action='ERROR'").get().n,rejectedDecisions);
  if(process.env.NIMO_THINK_PAYLOAD_SAMPLE){
    const {writeFileSync}=await import("node:fs");
    writeFileSync(process.env.NIMO_THINK_PAYLOAD_SAMPLE,JSON.stringify(payload));
  }
});

test("THINK explicitly takes an empty list when no citable outcome is visible",async t=>{
  const {DB,sqlite}=isolatedWorld();
  t.after(()=>sqlite.close());
  const {tick}=await loadWorldWorker();
  sqlite.exec("INSERT INTO events(kind,content,action) VALUES('thought','Yesterday was quiet.','OBSERVE')");
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    const payload=JSON.parse(init.body);
    const field=payload.tools.find(tool=>tool.name==="think").parameters.properties.evidenceEventIds;
    assert.equal(field.maxItems,0);
    assert.equal(field.items.enum,undefined);
    return response("think",{...args,evidenceEventIds:[]});
  });
  assert.equal((await tick(env(DB),true)).action,"THINK");
});
