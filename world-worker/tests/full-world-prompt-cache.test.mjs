import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const {tick}=await loadWorldWorker();
const name="config/world-prompt-20261215-v2.txt";
const fixtureText="Stable test world instructions.";
const file=readFileSync(new URL("../src/decision/world-prompt-pilot.ts",import.meta.url),"utf8");
const digest=Buffer.from(file.match(/DIGEST="([a-f0-9]{64})"/)[1],"hex");
const reply=args=>Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify(args)}],
  usage:{input_tokens:5300,output_tokens:100,input_tokens_details:{cached_tokens:3257}}});
const variants=p=>p.tools[0].parameters.properties.now.anyOf.flatMap(n=>n.properties.choice?.anyOf??[]);
const stableTools=p=>p.tools;
const offer=(ctx,action,kind,operation)=>ctx.availability.availableHere.find(x=>typeof x==="string"?x===action&&!kind&&!operation:x.action===action&&(!kind||x.kind===kind)&&(!operation||x.operation===operation));
const targets=x=>x?.target===undefined?[]:Array.isArray(x.target)?x.target:[x.target];
const travelMap=ctx=>Object.fromEntries((offer(ctx,"travel","object")?.target??"").split(" ").filter(Boolean).map(s=>s.split("=")));
const travelRef=(ctx,id)=>Number(Object.keys(travelMap(ctx)).find(key=>travelMap(ctx)[key]===id));
const has=(p,action,kind)=>variants(p).some(v=>v.properties.action.enum.includes(action)&&(!kind||v.properties.kind?.enum.includes(kind)));
const remember={now:{action:"remember",text:"Sample memory.",intentDisposition:"keep"},next:[],doneWhen:null,goalAssessment:null};
function setup(t,values={}){
  const {DB,sqlite}=isolatedWorld();
  t.after(()=>sqlite.close());
  sqlite.exec("UPDATE world_settings SET hunger_rate=0; UPDATE world_position SET x=4,y=4;");
  return {DB,sqlite,env:{DB,OPENAI_API_KEY:"offline",ACTION_SEQUENCES:"true",INTEGRATED_ACTION_QUEUE:"true",
    INTENTION_PROGRESS:"true",EVIDENCE_IDS_IN_CONTEXT:"true",STRUCTURED_THINKING:"true",
    REFLECTION_COMMITMENTS:"true",COMPACT_CONTEXT:"true",WORLD_PROMPT_CACHE_PILOT:"true",...values}};
}
function archive(t,env,approved=true){
  const bytes=new TextEncoder().encode(fixtureText);
  if(approved)t.mock.method(crypto.subtle,"digest",async(_a,data)=>{
    assert.deepEqual(new Uint8Array(data),bytes);
    return digest.buffer.slice(digest.byteOffset,digest.byteOffset+digest.byteLength);
  });
  env.ARCHIVES={get:async key=>{
    assert.equal(key,name);
    return {size:bytes.length,arrayBuffer:async()=>bytes.buffer};
  }, put:async()=>{}};
}

test("full prompt stays cached when travel and goal review switch off without changing those behaviours",async t=>{
  const {env,sqlite}=setup(t,{STABLE_TRAVEL_PILOT:"true",EXPERIMENT_GOAL_REVIEW:"true"});
  archive(t,env);
  const requests=[];
  t.mock.method(globalThis,"fetch",async(_url,req)=>{requests.push(JSON.parse(req.body));return reply(remember);});
  assert.equal((await tick(env,true)).status,"ok");
  sqlite.exec("UPDATE world_position SET x=8,y=9");
  env.STABLE_TRAVEL_PILOT="false";
  env.EXPERIMENT_GOAL_REVIEW="false";
  assert.equal((await tick(env,true)).status,"ok");
  assert.deepEqual(stableTools(requests[0]),stableTools(requests[1]));
  assert.deepEqual(requests[0].input[0],requests[1].input[0]);
  assert.deepEqual(requests[1].input[0].content[0].prompt_cache_breakpoint,{mode:"explicit",ttl:"30m"});
  assert.deepEqual(requests[1].prompt_cache_options,{mode:"explicit"});
  assert.match(requests[1].input[0].content[0].text,/^Stable test world/);
  const state=JSON.parse(requests[1].input[2].content);
  assert.equal(state.availability.travelIncluded,undefined);
  assert.equal(state.goalCompletion,undefined);
  assert.match(requests[1].input[1].content,/Goal review is not active/);
  assert.equal(JSON.parse(sqlite.prepare("SELECT metadata FROM action_trace WHERE kind='decide' ORDER BY id DESC LIMIT 1").get().metadata).promptVersion,"generic-v1");
});

test("disabled flag and unverified R2 content both keep the old request",async t=>{
  const {env}=setup(t);
  archive(t,env,false);
  let calls=0;
  t.mock.method(globalThis,"fetch",async(_url,req)=>{
    calls++;
    const p=JSON.parse(req.body);
    assert.equal(typeof p.input,"string");
    assert.equal(p.prompt_cache_options,undefined);
    return reply(remember);
  });
  assert.equal((await tick(env,true)).status,"ok");
  env.WORLD_PROMPT_CACHE_PILOT="false";
  env.ARCHIVES.get=async()=>assert.fail("disabled pilot attempted R2 read");
  assert.equal((await tick(env,true)).status,"ok");
  assert.equal(calls,2);
});

test("an unavailable fixed action constrains the next paid decision, then restores the cached schema",async t=>{
  const {env,sqlite}=setup(t);
  archive(t,env);
  const requests=[];
  t.mock.method(globalThis,"fetch",async(_url,req)=>{
    const p=JSON.parse(req.body);requests.push(p);
    if(requests.length===1)return reply({...remember,now:{choice:{action:"travel",kind:"object",target:99999},goal:null,intentDisposition:"keep"}});
    return reply(remember);
  });
  const recovery=()=>JSON.parse(sqlite.prepare("SELECT state FROM world").get().state).retryOfferedActions;
  assert.equal((await tick(env,true)).status,"model_error");
  assert.equal(recovery(),true);
  assert.deepEqual(Object.values(sqlite.prepare("SELECT x,y FROM world_position").get()),[4,4]);
  assert.equal((await tick(env,true)).status,"ok");
  assert.equal(recovery(),undefined);
  assert.equal((await tick(env,true)).status,"ok");
  const variants=p=>p.tools[0].parameters.properties.now.anyOf.flatMap(n=>n.properties.choice?.anyOf??[]);
  const travel=p=>variants(p).find(v=>v.properties.action.enum.includes("travel")&&v.properties.kind?.enum.includes("object")).properties.target;
  const offered=Object.keys(travelMap(JSON.parse(requests[1].input[2].content))).map(Number);
  assert.ok(offered.length);
  assert.deepEqual(travel(requests[1]).enum,offered);
  assert.ok(!has(requests[1],"eat"));
  assert.equal(travel(requests[0]).type,"integer");
  assert.equal(travel(requests[0]).enum,undefined);
  assert.deepEqual(requests[0].tools,requests[2].tools);
  assert.deepEqual(requests[0].input[0],requests[1].input[0]);
  assert.equal(requests.length,3);
});

test("today's blocked landmark coordinate approaches the same visible object",async t=>{
  const {env,sqlite}=setup(t);
  archive(t,env);
  sqlite.exec("UPDATE world_position SET x=2,y=7");
  t.mock.method(globalThis,"fetch",async()=>reply({...remember,now:{choice:{action:"travel",kind:"tile",x:6,y:10},goal:null,intentDisposition:"keep"}}));
  const one=await tick(env,true);
  assert.equal(one.status,"ok");
  // Replay continues a legitimate multi-tile journey without another decision.
  assert.ok(sqlite.prepare("SELECT id FROM events WHERE action='TRAVEL_START' AND content LIKE '%approaching%'").get());
  assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE action='TRAVEL_ERROR'").get().n,0);
});

test("bounded goals use the full-prompt schema with or without a fuller garden context",async t=>{
  const {env,sqlite}=setup(t);
  archive(t,env);
  const requests=[];
  t.mock.method(globalThis,"fetch",async(_url,req)=>{
    const p=JSON.parse(req.body);
    requests.push(p);
    return reply(env.BOUNDED_GOALS==="true"?{now:remember.now,next:[],doneWhen:null}:remember);
  });
  for(const richer of [false,true]){
    if(richer)sqlite.exec("UPDATE world_position SET x=8,y=9; INSERT INTO nimo_projects(title,objective,next_step,status) VALUES('Study','Paint the orchard','Observe at dusk','active')");
    for(const flag of ["false","true"]){
      env.BOUNDED_GOALS=flag;
      assert.equal((await tick(env,true)).status,"ok");
    }
  }
  assert.deepEqual(requests[0].input[0],requests[1].input[0]);
  assert.deepEqual(stableTools(requests[1]),stableTools(requests[3]));
  assert.ok(requests[1].tools[0].parameters.properties.doneWhen.anyOf);
  assert.ok(!requests[1].tools[0].parameters.properties.goalAssessment);
  assert.equal(JSON.parse(requests[1].input[2].content).goalLimit,null);
  const size=p=>Buffer.byteLength(JSON.stringify({input:p.input,tools:p.tools}));
  console.log("Bounded goal request bytes (baseline/candidate)",requests.map(size));
});


test("lean prompt preserves the stable schema and avoids reading the private archived prose",async t=>{
  const {env}=setup(t,{TIMED_REST:"true",WORK_ENERGY:"true"});
  archive(t,env);
  const requests=[];
  t.mock.method(globalThis,"fetch",async(_url,req)=>{requests.push(JSON.parse(req.body));return reply(remember);});
  assert.equal((await tick(env,true)).status,"ok");
  env.LEAN_WORLD_PROMPT="true";
  env.ARCHIVES.get=async()=>assert.fail("lean prompt must not read the pinned prose");
  assert.equal((await tick(env,true)).status,"ok");
  assert.deepEqual(requests[0].tools,requests[1].tools);
  const prompt=requests[1].input[0].content[0].text;
  assert.match(prompt,/You are Nimo, a character/);
  assert.match(prompt,/The Oracle provides knowledge/);
  assert.doesNotMatch(prompt,/\b(rest|pause|quiet|productive|entertain)\b/i);
  assert.doesNotMatch(prompt,/Energy, happiness and boredom are currently paused/);
  assert.match(prompt,/Energy ranges from 0 to 100\. Actions can consume energy; resting restores it\./);
  assert.doesNotMatch(requests[1].input[1].content,/\b(rest|resting|pause|energy)\b/i);
  assert.doesNotMatch(requests[1].input[1].content,/keep or resume useful work|rest starts a ten-minute pause/i);
  assert.deepEqual(requests[1].input[0].content[0].prompt_cache_breakpoint,{mode:"explicit",ttl:"30m"});
});

test("lean context presents energy with needs, not a dedicated rest object",async t=>{
  const {env,sqlite}=setup(t,{LEAN_WORLD_PROMPT:"true",LEAN_DECISION_CONTEXT:"true",TIMED_REST:"true",WORK_ENERGY:"true"});
  sqlite.exec("UPDATE world SET state=json_set(state,'$.emotions.energy',0.72,'$.emotions.hunger',0.57)");
  t.mock.method(globalThis,"fetch",async(_url,req)=>{
    const p=JSON.parse(req.body),x=JSON.parse(p.input[2].content);
    assert.equal(x.needsPercent.energy,72);
    assert.equal(x.needsPercent.fullness,43);
    assert.equal(Object.hasOwn(x,"rest"),false);
    assert.ok(x.availability.availableHere.includes("rest"));
    assert.doesNotMatch(p.input[1].content,/Forecasts assume|Typical energy costs|expectedEnergyAfter/);
    assert.match(p.input[0].content[0].text,/Energy ranges from 0 to 100\. Actions can consume energy; resting restores it\./);
    assert.doesNotMatch(p.input[1].content,/\b(rest|resting|pause|energy)\b/i);
    return reply(remember);
  });
  assert.equal((await tick(env,true)).status,"ok");
});

test("production lean prefix disables voluntary rest, energy and curiosity, even beside the nook",async t=>{
  const {env,sqlite}=setup(t,{LEAN_WORLD_PROMPT:"true",LEAN_DECISION_CONTEXT:"false",REST_ACTION_ENABLED:"false",TIMED_REST:"false",WORK_ENERGY:"false",CURIOSITY_ENABLED:"false",BOUNDED_GOALS:"true"});
  sqlite.exec("UPDATE world_position SET x=5,y=13; UPDATE world SET state=json_set(state,'$.emotions.energy',0.25,'$.emotions.curiosity',0.65,'$.curiosityActionHistory',json('[\"travel_to\"]'),'$.curiosityNoveltyKeys',json('[\"old-key\"]'))");
  const pause={startedAt:new Date().toISOString(),until:new Date(Date.now()+600000).toISOString(),atNook:true};
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.restPause',json(?))").run(JSON.stringify(pause));
  let calls=0;
  t.mock.method(globalThis,"fetch",async(_url,req)=>{
    calls++;
    const p=JSON.parse(req.body),x=JSON.parse(p.input[2].content);
    assert.doesNotMatch(p.input[0].content[0].text,/\b(rest|resting|energy|pause)\b/i);
    assert.doesNotMatch(p.input[1].content,/\b(rest|resting|energy|pause)\b/i);
    assert.equal(Object.hasOwn(x,"rest"),false);
    assert.equal(Object.hasOwn(x.needsPercent,"energy"),false);
    assert.equal(Object.hasOwn(x.needsPercent,"curiosity"),false);
    assert.doesNotMatch(p.input[0].content[0].text,/\bcuriosity\b/i);
    assert.ok(!x.availability.availableHere.includes("rest"));
    assert.ok(!JSON.stringify(p.tools).includes('"rest"'));
    assert.ok(JSON.stringify(p.tools).includes('"write_document"'));
    return reply({now:{choice:{action:"write_document",path:"note.txt",content:"A garden note."},goal:null,intentDisposition:"keep"},next:[],doneWhen:null});
  });
  assert.equal((await tick(env,true)).status,"ok");
  assert.equal(calls,1);
  const state=JSON.parse(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state);
  assert.equal(state.emotions.energy,0.25);
  assert.equal(state.emotions.curiosity,0.65);
  assert.deepEqual(state.curiosityActionHistory,["travel_to"]);
  assert.deepEqual(state.curiosityNoveltyKeys,["old-key"]);
  assert.equal(state.restPause,undefined);
  assert.ok(!state.tools.includes("rest"));
});


test("compact spatial context preserves actions, nearby movement and non-ID coordinates",async t=>{
  const requests=[];
  for(const flag of ["false","true"]){
    const {env}=setup(t,{LEAN_WORLD_PROMPT:"true",COMPACT_SPATIAL_CONTEXT:flag,BOUNDED_GOALS:"true"});
    t.mock.method(globalThis,"fetch",async(_url,req)=>{
      requests.push(JSON.parse(req.body));
      return reply({now:remember.now,next:[],doneWhen:null});
    });
    assert.equal((await tick(env,true)).status,"ok");
    t.mock.restoreAll();
  }
  const [baseline,candidate]=requests.map(p=>JSON.parse(p.input[2].content));
  assert.deepEqual(stableTools(requests[0]),stableTools(requests[1]));
  assert.deepEqual(requests[0].input[0],requests[1].input[0]);
  const flowerTargets=(baseline.perception.wildflowers??[]).filter(p=>!p.inReach).map(p=>p.id);
  const nonTravel=ctx=>({...ctx.availability,availableHere:ctx.availability.availableHere.filter(x=>x!==offer(ctx,"travel","object"))});
  assert.deepEqual(nonTravel(candidate),nonTravel(baseline));
  assert.deepEqual(Object.values(travelMap(candidate)),[...Object.values(travelMap(baseline)),...flowerTargets]);
  assert.deepEqual(baseline.perception.position,candidate.perception.position);
  assert.deepEqual(candidate.perception.directions,baseline.perception.directions.map(({destination,...d})=>d));
  assert.deepEqual(candidate.perception.wildflowers,baseline.perception.wildflowers?.map(({id,blooms,inReach})=>({id,blooms,inReach})));
  assert.deepEqual(candidate.perception.otherVisibleObjectIds,baseline.perception.visibleObjects.filter(o=>!Object.values(travelMap(baseline)).includes(o.id)).map(o=>o.id));
  assert.equal(candidate.navigation.visibleTerrain,undefined);
  const {origin,rows}=candidate.navigation.localTerrain;
  const full=baseline.navigation.visibleTerrain;
  assert.ok(rows.length<=5&&rows.every(r=>r.length<=5));
  assert.deepEqual(rows,full.rows.slice(origin.y-full.origin.y,origin.y-full.origin.y+rows.length).map(r=>r.slice(origin.x-full.origin.x,origin.x-full.origin.x+rows[0].length)));
  assert.deepEqual(candidate.navigation.recentFailures,baseline.navigation.recentFailures);
  assert.deepEqual(candidate.garden.plots,baseline.garden.plots.map(({x,y,...p})=>p));
  assert.ok(JSON.stringify(requests[1]).length<JSON.stringify(requests[0]).length);
  console.log("Spatial comparison request bytes",requests.map(p=>Buffer.byteLength(JSON.stringify(p))));
});


test("compact flower IDs support verified travel and picking without exposing coordinates",async t=>{
  const {env,sqlite}=setup(t,{LEAN_WORLD_PROMPT:"true",COMPACT_SPATIAL_CONTEXT:"true",BOUNDED_GOALS:"true"});
  const id="wildflowers_7_5";
  sqlite.exec("INSERT INTO wildflower_patches(id,x,y,blooms,planted_at) VALUES('wildflowers_7_5',6,4,3,0)");
  let calls=0;
  t.mock.method(globalThis,"fetch",async(_url,req)=>{
    const p=JSON.parse(req.body),x=JSON.parse(p.input[2].content);
    const flower=x.perception.wildflowers.find(p=>p.id===id);
    assert.deepEqual(flower,{id,blooms:3,inReach:calls>0});
    if(calls++===0){
      assert.ok(travelRef(x,id)>0);
      return reply({now:{choice:{action:"travel",kind:"object",target:travelRef(x,id)},goal:null,intentDisposition:"keep"},next:[],doneWhen:null});
    }
    assert.ok(!Object.values(travelMap(x)).includes(id));
    assert.ok(targets(offer(x,"collect","flowers")).includes(id));
    return reply({now:{choice:{action:"collect",kind:"flowers",target:id},goal:null,intentDisposition:"keep"},next:[],doneWhen:null});
  });
  assert.equal((await tick(env,true)).status,"ok");
  assert.deepEqual(Object.values(sqlite.prepare("SELECT x,y FROM world_position").get()),[6,4]);
  assert.equal((await tick(env,true)).status,"ok");
  assert.equal(sqlite.prepare("SELECT blooms FROM wildflower_patches WHERE id=?").get(id).blooms,2);
  assert.equal(calls,2);
});


const oldArtFixtures=`INSERT INTO nimo_sketchbook(id,owned_at,purchase_key) VALUES(1,'2026-12-12','fixture');
  INSERT INTO nimo_sketches(title,intention,status,stroke_count) VALUES
  ('Quiet intervals','Study space','finished',1),('Warm canopy','Study foliage','finished',1),
  ('Blue shape','Study tone','finished',1),('River study','Study motion','finished',1),
  ('Soft shadows','Study light','finished',1);`;

test("conditional artwork history hides prior titles but preserves the full capability catalogue",async t=>{
  for(const richer of [false,true]){
    const requests=[];
    for(const flag of ["false","true"]){
      const {env,sqlite}=setup(t,{LEAN_WORLD_PROMPT:"true",COMPACT_SPATIAL_CONTEXT:"true",
        BOUNDED_GOALS:"true",CONDITIONAL_ART_HISTORY:flag});
      sqlite.exec(oldArtFixtures);
      if(richer)sqlite.exec("UPDATE world_position SET x=7,y=4; UPDATE vending_state SET inspected_at=CURRENT_TIMESTAMP; INSERT INTO world_food_inventory(fruit) VALUES('amber'),('blue')");
      t.mock.method(globalThis,"fetch",async(_url,req)=>{
        requests.push(JSON.parse(req.body));
        return reply({now:remember.now,next:[],doneWhen:null});
      });
      assert.equal((await tick(env,true)).status,"ok");
      t.mock.restoreAll();
    }
    const [a,b]=requests.map(p=>JSON.parse(p.input[2].content));
    assert.equal(a.sketchbook.recent.length,5);
    assert.deepEqual(b.sketchbook,{owned:true,active:null});
    assert.deepEqual(requests[0].tools,requests[1].tools);
    assert.deepEqual(requests[0].input.slice(0,2),requests[1].input.slice(0,2));
    assert.deepEqual(a.availability,b.availability);
    assert.ok(offer(b,"sketch",undefined,"start"));
    assert.ok(b.availability.availableHere.includes("search_memory"));
    const size=p=>Buffer.byteLength(JSON.stringify(p));
    assert.ok(size(requests[1])<size(requests[0]));
    console.log("Conditional art history request bytes (baseline/candidate; fuller="+richer+")",requests.map(size));
  }
});

test("recent art returns after a voluntarily started sketch and disappears after the page closes",async t=>{
  const {env,sqlite}=setup(t,{LEAN_WORLD_PROMPT:"true",COMPACT_SPATIAL_CONTEXT:"true",
    BOUNDED_GOALS:"true",CONDITIONAL_ART_HISTORY:"true"});
  sqlite.exec(oldArtFixtures);
  let call=0,id;
  t.mock.method(globalThis,"fetch",async(_url,req)=>{
    const p=JSON.parse(req.body),x=JSON.parse(p.input[2].content);
    call++;
    if(call===1){
      assert.equal(x.sketchbook.recent,undefined);
      assert.ok(offer(x,"sketch",undefined,"start"));
      return reply({now:{choice:{action:"sketch",operation:"start",title:"New drawing",intention:"Study rain",paper:null},
        goal:null,intentDisposition:"keep"},next:[],doneWhen:null});
    }
    if(call===2){
      id=x.sketchbook.active.id;
      assert.equal(x.sketchbook.active.title,"New drawing");
      assert.ok(x.sketchbook.recent.some(d=>d.title==="Quiet intervals"||d.title==="Warm canopy"));
      return reply({now:{choice:{action:"sketch",operation:"finish",target:id,status:"abandoned"},
        goal:null,intentDisposition:"keep"},next:[],doneWhen:null});
    }
    assert.deepEqual(x.sketchbook,{owned:true,active:null});
    return reply({now:remember.now,next:[],doneWhen:null});
  });
  for(let i=0;i<3;i++)assert.equal((await tick(env,true)).status,"ok");
  assert.equal(call,3);
  assert.equal(sqlite.prepare("SELECT status FROM nimo_sketches WHERE id=?").get(id).status,"abandoned");
});

test("a self-chosen bounded drawing goal can recall the recent catalogue before opening a sketch",async t=>{
  const {env,sqlite}=setup(t,{LEAN_WORLD_PROMPT:"true",COMPACT_SPATIAL_CONTEXT:"true",
    BOUNDED_GOALS:"true",CONDITIONAL_ART_HISTORY:"true"});
  sqlite.exec(oldArtFixtures);
  const goal="Draw a study of rain";
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?,'$.boundedGoal',json(?))").run(goal,
    JSON.stringify({goal,contract:{outcomes:["start_sketch","finish_sketch"],targets:[null,null],stopAfter:5,at:null},evidence:[],withoutProgress:0}));
  t.mock.method(globalThis,"fetch",async(_url,req)=>{
    const x=JSON.parse(JSON.parse(req.body).input[2].content);
    assert.equal(x.currentIntention,goal);
    assert.equal(x.sketchbook.active,null);
    assert.equal(x.sketchbook.recent.length,5);
    return reply({now:remember.now,next:[],doneWhen:null});
  });
  assert.equal((await tick(env,true)).status,"ok");
});

test("cached planting field is reconciled with empty bag and only held seeds are consumed",async t=>{
  const {env,sqlite}=setup(t,{LEAN_WORLD_PROMPT:"true"});
  sqlite.exec("UPDATE world_position SET x=10,y=9; DELETE FROM garden_inventory WHERE kind IN ('seed_packet','carrot_seeds','tomato_seeds')");
  const requests=[];
  t.mock.method(globalThis,"fetch",async(_url,req)=>{
    requests.push(JSON.parse(req.body));
    return reply({...remember,now:{choice:{action:"plant",kind:"plot",target:"plot_001",seed:requests.length===2?null:"carrot_seeds"},goal:null,intentDisposition:"keep"}});
  });
  const plot=()=>sqlite.prepare("SELECT planted_at,crop FROM garden_plots WHERE id='plot_001'").get();
  for(let i=0;i<2;i++){
    assert.equal((await tick(env,true)).status,"ok");
    assert.equal(plot().planted_at,null);
    assert.match(JSON.parse(requests[i].input[2].content).plantingBlocked,/No seed packets/);
  }
  assert.ok(sqlite.prepare("SELECT 1 FROM events WHERE content LIKE '%You need seeds in your bag to plant.%'").get());
  sqlite.exec("INSERT INTO garden_inventory(kind) VALUES('carrot_seeds')");
  assert.equal((await tick(env,true)).status,"ok");
  assert.equal(plot().crop,"carrot");
  assert.ok(plot().planted_at>0);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM garden_inventory WHERE kind='carrot_seeds'").get().n,0);
  assert.equal(JSON.parse(requests[2].input[2].content).plantingBlocked,undefined);
  assert.deepEqual(requests[0].tools,requests[2].tools);
});

test("argument shape rejection gets an exact live recovery menu and safe feedback",async t=>{
  const {env,sqlite}=setup(t,{LEAN_WORLD_PROMPT:"true"});
  sqlite.exec("UPDATE world_position SET x=10,y=9; DELETE FROM garden_inventory WHERE kind IN ('seed_packet','carrot_seeds','tomato_seeds')");
  const requests=[];
  t.mock.method(globalThis,"fetch",async(_url,req)=>{
    requests.push(JSON.parse(req.body));
    if(requests.length===1)return reply({...remember,now:{choice:{action:"plant",kind:"plot",seed:"carrot_seeds",secretField:"private"},goal:null,intentDisposition:"keep"}});
    if(requests.length===2)return reply({...remember,now:{choice:{action:"plant",kind:"plot",target:"plot_001"},goal:null,intentDisposition:"keep"}});
    return reply(remember);
  });
  const state=()=>JSON.parse(sqlite.prepare("SELECT state FROM world").get().state);
  assert.equal((await tick(env,true)).status,"model_error");
  assert.equal(state().retryOfferedActions,true);
  assert.deepEqual(state().lastDecisionRejection.missingFields,["plotId"]);
  assert.equal(state().lastDecisionRejection.unexpectedFieldCount,1);
  assert.ok(!JSON.stringify(state().lastDecisionRejection).includes("secretField"));
  assert.equal((await tick(env,true)).status,"ok");
  const ctx=JSON.parse(requests[1].input[2].content);
  assert.equal(ctx.lastDecisionRejection.attemptedAction,"plant_seed");
  assert.deepEqual(ctx.lastDecisionRejection.missingFields,["plotId"]);
  const variants=requests[1].tools[0].parameters.properties.now.anyOf.flatMap(n=>n.properties.choice?.anyOf??[]);
  const plant=variants.find(v=>v.properties.action.enum.includes("plant")&&v.properties.kind?.enum.includes("plot"));
  assert.equal(plant.properties.seed,undefined);
  assert.ok(plant.properties.target.enum.includes("plot_001"));
  assert.equal(state().retryOfferedActions,undefined);
  assert.equal(state().lastDecisionRejection,undefined);
  assert.equal((await tick(env,true)).status,"ok");
  assert.deepEqual(requests[0].tools,requests[2].tools);
  assert.equal(JSON.parse(requests[2].input[2].content).lastDecisionRejection,undefined);
});

test("live offers only include reachable objects, carried food and local sales; the cached contract stays stable",async t=>{
  const {env,sqlite}=setup(t,{LEAN_WORLD_PROMPT:"true",COMPACT_SPATIAL_CONTEXT:"true"});
  sqlite.exec("DELETE FROM world_food_inventory; DELETE FROM garden_inventory;");
  const requests=[];
  t.mock.method(globalThis,"fetch",async(_url,req)=>{
    const p=JSON.parse(req.body);requests.push(p);
    const ctx=JSON.parse(p.input[2].content);
    assert.ok(Object.keys(travelMap(ctx)).length);
    if(requests.length===1){
      assert.equal(offer(ctx,"eat"),undefined);
      assert.equal(offer(ctx,"sell",undefined,"quote"),undefined);
    }else{
      assert.ok(targets(offer(ctx,"eat")).includes("carrot"));
      if(requests.length===2){
        assert.ok(targets(offer(ctx,"eat")).includes("amber"));
        assert.ok(offer(ctx,"sell",undefined,"quote"));
      }else{
        assert.ok(!targets(offer(ctx,"eat")).includes("amber"));
        assert.equal(offer(ctx,"sell",undefined,"quote"),undefined);
      }
    }
    return reply(remember);
  });
  assert.equal((await tick(env,true)).status,"ok");
  sqlite.exec("UPDATE world_position SET x=10,y=4; INSERT INTO world_food_inventory(fruit) VALUES('amber'); INSERT INTO garden_inventory(kind) VALUES('carrot');");
  assert.equal((await tick(env,true)).status,"ok");
  sqlite.exec("UPDATE world_position SET x=4,y=4; DELETE FROM world_food_inventory;");
  assert.equal((await tick(env,true)).status,"ok");
  assert.deepEqual(stableTools(requests[0]),stableTools(requests[1]));
  assert.deepEqual(stableTools(requests[0]),stableTools(requests[2]));
});

test("flower picking is a known capability but only offered with enough room and a live patch",async t=>{
  const {env,sqlite}=setup(t,{LEAN_WORLD_PROMPT:"true",COMPACT_SPATIAL_CONTEXT:"true"});
  sqlite.exec("UPDATE world_position SET x=13,y=11; DELETE FROM world_food_inventory; DELETE FROM garden_inventory; DELETE FROM wildflower_inventory;");
  sqlite.exec("INSERT INTO wildflower_inventory(kind) VALUES "+Array(8).fill("('wildflower')").join(","));
  const requests=[];
  t.mock.method(Math,"random",()=>0.5);
  t.mock.method(globalThis,"fetch",async(_url,req)=>{
    const p=JSON.parse(req.body);requests.push(p);
    const ctx=JSON.parse(p.input[2].content),pick=offer(ctx,"collect","flowers");
    assert.match(p.input[0].content[0].text,/Picking needs two free bag slots/);
    if(requests.length===2){
      assert.equal(ctx.flowerPickingBlocked,undefined);
      assert.deepEqual(targets(pick),["wildflowers_001"]);
      return reply({...remember,now:{choice:{action:"collect",kind:"flowers",target:"wildflowers_001"},goal:null,intentDisposition:"keep"}});
    }
    assert.equal(pick,undefined);
    assert.match(ctx.flowerPickingBlocked,/Free 1 more slot/);
    return requests.length===1?reply({...remember,now:{choice:{action:"discard",kind:"garden_item",target:"wildflower"},goal:null,intentDisposition:"keep"}}):reply(remember);
  });
  for(let i=0;i<3;i++)assert.equal((await tick(env,true)).status,"ok");
  assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE action='FLOWERS_PICKED'").get().n,1);
  assert.deepEqual(stableTools(requests[0]),stableTools(requests[1]));
  assert.deepEqual(stableTools(requests[0]),stableTools(requests[2]));
  console.log("Flower blocker request bytes (blocked/available/blocked)",requests.map(p=>Buffer.byteLength(JSON.stringify(p))));
});

test("journal-only mode removes document capabilities, workspace and note memories from cached and ordinary prompts",async t=>{
 const {env,sqlite}=setup(t,{DOCUMENT_ACTIONS_ENABLED:"false",LEAN_WORLD_PROMPT:"true",REST_ACTION_ENABLED:"false"});
 sqlite.exec(`INSERT INTO documents(path,content,revision) VALUES('legacy-note.txt','Legacy note sentinel',7);
 INSERT INTO events(kind,action,content) VALUES('thought','ACT','Revise legacy-note.txt'),('tool','WRITE_OK','WRITE OK: legacy-note.txt revision 7'),('tool','RETRIEVAL_OK','{"path":"legacy-note.txt","content":"Legacy note sentinel","revision":7}');
 INSERT INTO consolidated_memories_v2(subject,statement,category,status,confidence) VALUES('writing:legacy','Revise the legacy-note.txt document','experience','established',0.9);
 UPDATE world SET state=json_set(state,'$.currentGoal','Revise legacy-note.txt');`);
 const requests=[];
 t.mock.method(globalThis,"fetch",async(_url,req)=>{
   const p=JSON.parse(req.body);requests.push(p);
   const serialized=JSON.stringify(p);
   assert.doesNotMatch(serialized,/write_document|read_document|legacy-note\.txt|Legacy note sentinel|WRITE_OK|writing:legacy/i);
   assert.match(serialized,/write_journal/);
   if(requests.length===2)assert.match(serialized,/I added robots\.txt to the Crop Timer website/);
   return reply({...remember,now:{action:"write_journal",text:requests.length===1?"I added robots.txt to the Crop Timer website":"Garden entry 2",intentDisposition:"keep"}});
 });
 assert.equal((await tick(env,true)).status,"ok");
 assert.ok(Array.isArray(requests[0].input));
 env.WORLD_PROMPT_CACHE_PILOT="false";
 assert.equal((await tick(env,true)).status,"ok");
 const entries=sqlite.prepare("SELECT id,content FROM events WHERE action='WRITE_JOURNAL' ORDER BY id").all();
 assert.deepEqual(entries.map(x=>x.content),["I added robots.txt to the Crop Timer website","Garden entry 2"]);
 assert.notEqual(entries[0].id,entries[1].id);
 assert.deepEqual({...sqlite.prepare("SELECT path,content,revision FROM documents").get()},{path:"legacy-note.txt",content:"Legacy note sentinel",revision:7});
 const world=JSON.parse(sqlite.prepare("SELECT state FROM world").get().state);
 assert.equal(world.tools.includes("write_document"),false);
});
test("a stale provider document choice cannot modify the saved note",async t=>{
 const {env,sqlite}=setup(t,{DOCUMENT_ACTIONS_ENABLED:"false",LEAN_WORLD_PROMPT:"true"});
 sqlite.exec("INSERT INTO documents(path,content,revision) VALUES('legacy-note.txt','original',7)");
 t.mock.method(globalThis,"fetch",async()=>reply({...remember,now:{choice:{action:"write_document",path:"legacy-note.txt",content:"changed"},goal:null,intentDisposition:"keep"}}));
 const result=await tick(env,true);assert.ok(["model_error","ok"].includes(result.status));
 assert.equal(sqlite.prepare("SELECT content FROM documents WHERE path='legacy-note.txt'").get().content,"original");
 assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE action='WRITE_OK'").get().n,0);
});

test("same archived-note state yields a smaller cached actor request with documents disabled",async t=>{
 const requests=[];
 for(const enabled of ["true","false"]){
   const {env,sqlite}=setup(t,{DOCUMENT_ACTIONS_ENABLED:enabled,LEAN_WORLD_PROMPT:"true"});
   for(let i=0;i<12;i++)sqlite.prepare("INSERT INTO documents(path,content,revision) VALUES(?,?,?)").run("quiet-note-"+i+".txt","Old saved note "+i,20+i);
   sqlite.exec("INSERT INTO events(kind,action,content) VALUES('tool','WRITE_OK','WRITE OK: quiet-note-1.txt revision 21')");
   t.mock.method(globalThis,"fetch",async(_url,req)=>{requests.push(JSON.parse(req.body));return reply(remember);});
   assert.equal((await tick(env,true)).status,"ok");
   t.mock.restoreAll();
 }
 const original=Buffer.byteLength(JSON.stringify(requests[0])),candidate=Buffer.byteLength(JSON.stringify(requests[1]));
 assert.ok(candidate<original);
 console.log("Matched cached actor request bytes with / without legacy documents",original,candidate);
});

test("disabled documents cannot restore the old pinned document-writing section",async t=>{
 const {env}=setup(t,{DOCUMENT_ACTIONS_ENABLED:"false",LEAN_WORLD_PROMPT:"false"});
 let calls=0;
 env.ARCHIVES={get:async()=>assert.fail("Legacy pinned document instructions must not be loaded"),put:async()=>{}};
 t.mock.method(globalThis,"fetch",async(_url,req)=>{
  const p=JSON.parse(req.body);
  const instructions=Array.isArray(p.input)?p.input.filter(m=>m.role==="developer").map(m=>typeof m.content==="string"?m.content:m.content[0].text).join("\n"):p.messages?.[0]?.content??p.input.split("\n\n")[0];
  assert.doesNotMatch(instructions,/write_document|read_document|\.txt|text documents|document write|write or revise a short virtual text document|writes replace|writing replaces|workspace to 100 files/i);
  assert.match(instructions,/write_journal appends a separate journal entry wherever that action is offered/);
  assert.doesNotMatch(JSON.stringify(p.tools??p.response_format),/write_document|read_document/);
  if(++calls===1)assert.ok(Array.isArray(p.input));
  if(p.messages)return Response.json({choices:[{message:{content:JSON.stringify({action:"WRITE_JOURNAL",monologue:"A separate journal entry.",activity:"writing in journal",goal:null,identityUpdate:null,toolCall:null,replyIntent:null,intentDisposition:"keep"})}}]});
  return reply(remember);
 });
 assert.equal((await tick(env,true)).status,"ok");
 env.WORLD_PROMPT_CACHE_PILOT="false";
 assert.equal((await tick(env,true)).status,"ok");
 env.COMPACT_CONTEXT="false";
 assert.equal((await tick(env,true)).status,"ok");
 env.OPENAI_MODEL="gpt-4.1-mini";
 assert.equal((await tick(env,true)).status,"ok");
 assert.equal(calls,4);
});

test("repeated late validation failures use safe specific feedback on the next normal turn",async t=>{
  const {env,sqlite}=setup(t,{LEAN_WORLD_PROMPT:"true",SOCIAL_DRAFTS_ENABLED:"true"});
  sqlite.exec("INSERT INTO nimo_projects(title,objective,next_step,status) VALUES('A Pollinator Snapshot Routine','Observe pollinators','Record a snapshot','active')");
  const requests=[],archives=[];
  env.ARCHIVES={put:async(_key,body)=>archives.push(JSON.parse(body))};
  const privateText="UNTRUSTED_PRIVATE_ARGUMENT";
  const project=(nextStep,progressNote)=>({...remember,now:{choice:{action:"project",operation:"update",target:1,
    nextStep,progressNote,status:"active"},goal:null,intentDisposition:"keep"}});
  t.mock.method(globalThis,"fetch",async(_url,req)=>{
    const payload=JSON.parse(req.body);requests.push(payload);
    const ctx=JSON.parse(payload.input[2].content);
    assert.deepEqual(ctx.projectTextLimits.maxCharacters,{title:100,objective:400,nextStep:300,progressNote:500});
    assert.match(ctx.projectTextLimits.nextStep,/One concrete next action/);
    assert.match(ctx.projectTextLimits.guidance,/meaningfully changes/);
    const update=variants(payload).find(v=>v.properties.action.enum.includes("project")&&v.properties.operation?.enum.includes("update"));
    assert.match(update.properties.nextStep.description,/Maximum 300 characters/);
    assert.match(update.properties.progressNote.description,/Maximum 500 characters/);
    if(requests.length===1)return reply(project(privateText.repeat(20),"Short note"));
    if(requests.length===2)return reply(project("Record a snapshot",privateText.repeat(30)));
    return reply(project("Record a snapshot at fixed distance.","Note weather and time."));
  });
  const state=()=>JSON.parse(sqlite.prepare("SELECT state FROM world").get().state);
  const feedback=()=>state().lastDecisionRejection;
  assert.equal((await tick(env,true)).status,"model_error");
  assert.equal(requests.length,1);
  assert.equal(state().retryOfferedActions,true);
  assert.equal(feedback().reasonCode,"decision_validation_failed");
  assert.equal(feedback().attemptedAction,"update_project");
  assert.match(feedback().constraint,/nextStep.*300/);
  assert.equal(sqlite.prepare("SELECT next_step FROM nimo_projects WHERE id=1").get().next_step,"Record a snapshot");
  assert.equal((await tick(env,true)).status,"model_error");
  assert.equal(requests.length,2);
  const ctx=JSON.parse(requests[1].input[2].content);
  assert.match(ctx.lastDecisionRejection.constraint,/nextStep.*300/);
  assert.match(ctx.lastDecisionRejection.guidance,/no action ran/i);
  assert.match(feedback().constraint,/progressNote.*500/);
  assert.equal(has(requests[1],"manage_website"),false);
  assert.equal((await tick(env,true)).status,"ok");
  assert.equal(requests.length,3);
  assert.match(JSON.parse(requests[2].input[2].content).lastDecisionRejection.constraint,/progressNote.*500/);
  assert.equal(state().retryOfferedActions,undefined);
  assert.equal(feedback(),undefined);
  assert.equal(sqlite.prepare("SELECT next_step FROM nimo_projects WHERE id=1").get().next_step,"Record a snapshot at fixed distance.");
  const failed=archives.filter(a=>a.outcome?.status==="failed");
  assert.equal(failed.length,2);
  assert.match(failed[0].outcome.diagnostic.constraint,/nextStep.*300/);
  assert.ok(!JSON.stringify(failed).includes(privateText));
  assert.ok(!JSON.stringify(state()).includes(privateText));
  assert.ok(!JSON.stringify(sqlite.prepare("SELECT * FROM events WHERE action='ERROR'").all()).includes(privateText));
  assert.equal((await tick(env,true)).status,"ok");
  assert.deepEqual(stableTools(requests[0]),stableTools(requests[3]));
  assert.equal(JSON.parse(requests[3].input[2].content).lastDecisionRejection,undefined);
});

test("provider HTTP failure stays separate from action validation recovery",async t=>{
  const {env,sqlite}=setup(t,{LEAN_WORLD_PROMPT:"true"});
  archive(t,env);
  t.mock.method(globalThis,"fetch",async()=>Response.json({error:{message:"unavailable"}},{status:503}));
  assert.equal((await tick(env,true)).status,"model_error");
  const state=JSON.parse(sqlite.prepare("SELECT state FROM world").get().state);
  assert.equal(state.lastDecisionRejection,undefined);
  assert.equal(state.retryOfferedActions,undefined);
});


test("project text at the contract boundaries persists without truncation on the first normal decision",async t=>{
 const {env,sqlite}=setup(t,{LEAN_WORLD_PROMPT:"true"});
 sqlite.exec("INSERT INTO nimo_projects(title,objective,next_step,status) VALUES('Pollinator Snapshot','Observe pollinators','Previous step','active')");
 const nextStep="n".repeat(300),progressNote="p".repeat(500);
 let calls=0;
 t.mock.method(globalThis,"fetch",async(_url,req)=>{
   calls++;
   const payload=JSON.parse(req.body);
   const ctx=JSON.parse(payload.input[2].content);
   assert.equal(ctx.projectTextLimits.maxCharacters.nextStep,300);
   assert.equal(ctx.lastDecisionRejection,undefined);
   const update=variants(payload).find(v=>v.properties.action.enum.includes("project")&&v.properties.operation?.enum.includes("update"));
   assert.equal(update.properties.nextStep.type,"string");
   assert.match(update.properties.nextStep.description,/Maximum 300 characters/);
   assert.match(update.properties.progressNote.description,/Maximum 500 characters/);
   return reply({...remember,now:{choice:{action:"project",operation:"update",target:1,nextStep,progressNote,status:"active"},goal:null,intentDisposition:"keep"}});
 });
 assert.equal((await tick(env,true)).status,"ok");
 assert.equal(calls,1);
 assert.deepEqual({...sqlite.prepare("SELECT next_step,progress_note,status FROM nimo_projects WHERE id=1").get()},
   {next_step:nextStep,progress_note:progressNote,status:"active"});
 assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE action='PROJECT_NOTES_EDITED'").get().n,1);
});


// Reduced replay of traces 31745 and 31838: a spent reflection and an
// unavailable terminal action were still represented by the cached schema.
test("exact action schema trial hides spent reflection and off-terminal drafts",async t=>{
 const {env,sqlite}=setup(t,{EXACT_ACTION_SCHEMA:"true",REFLECTION_FOLLOW_THROUGH:"true"});
 archive(t,env);
 sqlite.prepare("INSERT INTO events(kind,content,action) VALUES('thought','Finished thinking about an observation.','THINK')").run();
 const requests=[];
 t.mock.method(globalThis,"fetch",async(_url,req)=>{requests.push(JSON.parse(req.body));return reply(remember);});
 assert.equal((await tick(env,true)).status,"ok");
 const p=requests[0],ctx=JSON.parse(p.input[2].content);
 const now=p.tools[0].parameters.properties.now.anyOf;
 assert.ok(!now.some(v=>v.properties.action?.enum.includes("think")));
 assert.ok(!has(p,"write_code_draft"));
 assert.ok(!has(p,"harvest"));
 assert.ok(has(p,"travel","object"));
 const offered=Object.keys(travelMap(ctx)).map(Number);
 assert.deepEqual(variants(p).find(v=>v.properties.action.enum.includes("travel")&&v.properties.kind?.enum.includes("object")).properties.target.enum,offered);
 assert.equal(requests.length,1);
});

test("29 Dec regression: exact menu does not offer planting in an empty plot without seeds",async t=>{
 const {env,sqlite}=setup(t,{LEAN_WORLD_PROMPT:"true",EXACT_ACTION_SCHEMA:"true"});
 sqlite.exec("UPDATE world_position SET x=10,y=9; DELETE FROM garden_inventory WHERE kind IN ('seed_packet','carrot_seeds','tomato_seeds')");
 const requests=[];
 t.mock.method(globalThis,"fetch",async(_url,req)=>{
  const p=JSON.parse(req.body);requests.push(p);
  const variants=p.tools[0].parameters.properties.now.anyOf.flatMap(n=>n.properties.choice?.anyOf??[]);
  const plant=variants.find(v=>v.properties.action.enum.includes("plant")&&v.properties.kind?.enum.includes("plot"));
  if(requests.length===1){assert.equal(plant,undefined);assert.match(JSON.parse(p.input[2].content).plantingBlocked,/No seed packets/);return reply(remember);}
  assert.ok(plant.properties.target.enum.includes("plot_001"));
  return reply({...remember,now:{choice:{action:"plant",kind:"plot",target:"plot_001"},goal:null,intentDisposition:"keep"}});
 });
 assert.equal((await tick(env,true)).status,"ok");
 assert.equal(sqlite.prepare("SELECT planted_at FROM garden_plots WHERE id='plot_001'").get().planted_at,null);
 sqlite.exec("INSERT INTO garden_inventory(kind) VALUES('carrot_seeds')");
 assert.equal((await tick(env,true)).status,"ok");
 assert.equal(sqlite.prepare("SELECT crop FROM garden_plots WHERE id='plot_001'").get().crop,"carrot");
});
