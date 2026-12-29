import test from "node:test";
import assert from "node:assert/strict";
import { isolatedWorld, loadWorldWorker } from "../scripts/isolated-world.mjs";

const worker=await loadWorldWorker();
const envFor=DB=>({DB,OPENAI_API_KEY:"mock",MEMORY_CONSOLIDATION_ENABLED:"true"});
const decision=(name,args)=>Response.json({output:[{type:"function_call",name,
  arguments:JSON.stringify({intentDisposition:"keep",...args})}]});
const review=memories=>Response.json({choices:[{message:{content:JSON.stringify({reviewSummary:"Mock review",memories})}}]});

test("verified eating travels through the shared experience, consolidation and recall path",async t=>{
  const {DB,sqlite}=isolatedWorld();
  sqlite.exec(`INSERT INTO world_food_inventory(fruit) VALUES('amber');
    INSERT INTO world_food_memory(fruit,count,informative,mean,minimum_relief,helpful,harmful)
    VALUES('amber',10,10,18,0,0,10);`);
  const requests=[];
  let primary=0, reviews=0;
  t.mock.method(globalThis,"fetch",async (url,init)=>{
    const request=JSON.parse(init.body);
    requests.push(request);
    if(String(url).endsWith("/responses")){
      primary++;
      if(primary===1)return decision("eat_item",{item:"amber"});
      if(primary===7)return decision("search_memory",{query:"amber fullness"});
      return decision("think",{text:"I am considering what to explore."});
    }
    reviews++;
    const batch=JSON.parse(request.messages[1].content);
    const eaten=batch.experiences.find(e=>e.action==="eat_item");
    assert.ok(eaten?.verified);
    assert.match(eaten.text,/Ate amber fruit\. Fullness .*\(\+35 percentage points\)/);
    assert.doesNotMatch(eaten.text,/success|EAT OK/i);
    return review([{operation:"create",kind:"semantic",subject:"fruit:amber",category:"food",
      statement:"Amber fruit made fullness fall by 18 points.",confidence:0.8,
      evidenceIds:[eaten.id],contradicts:[]}]);
  });
  const env=envFor(DB);
  for(let i=0;i<6;i++)assert.equal((await worker.tick(env,true)).status,"ok");
  assert.equal(reviews,1);
  const episode=sqlite.prepare("SELECT * FROM episodic_memory WHERE subject='amber'").get();
  const outcome=JSON.parse(episode.outcome_json);
  assert.equal(outcome.fruit,"amber");
  assert.ok(Math.abs(outcome.afterFullness-outcome.beforeFullness-35)<0.01);
  assert.equal(outcome.censored,false);
  assert.deepEqual(outcome.needEffects,[{subjectId:"fruit:amber",metric:"fullness",
    before:outcome.beforeFullness,after:outcome.afterFullness,censored:false}]);
  assert.equal(sqlite.prepare("SELECT event_id FROM memory_evidence_v2").get().event_id,episode.event_id);
  assert.equal(sqlite.prepare("SELECT count FROM world_food_memory").get().count,10);
  const memory=sqlite.prepare("SELECT memory_kind,statement FROM consolidated_memories_v2").get();
  assert.equal(memory.memory_kind,"semantic");
  assert.match(memory.statement,/\(\+35 percentage points\)/);
  assert.doesNotMatch(memory.statement,/fall/);
  assert.equal(await worker.consolidatePersonalExperiences(env),undefined);
  sqlite.exec("UPDATE world SET state=json_set(state,'$.emotions.hunger',0.6) WHERE id=1");
  await worker.tick(env,true);
  assert.match(requests.at(-1).input,/"recentMemories":\[\{"id":1/);
  const hits=await worker.searchHistoricalMemory(DB,"amber fullness");
  assert.ok(hits.some(hit=>hit.source==="episodic"&&hit.id===episode.event_id));
  assert.ok(hits.some(hit=>hit.source==="memory"&&hit.id===1));
  await worker.tick(env,true);
  assert.match(requests.at(-1).input,/"retrieved":/);
  await worker.tick(env,true);
  assert.doesNotMatch(requests.at(-1).input,/"retrieved":/);
  sqlite.exec(`UPDATE world SET state=json_set(state,'$.emotions.hunger',1,'$.currentGoal','Draw the open-grass sketch') WHERE id=1;
    INSERT INTO world_food_inventory(fruit) VALUES('amber');
    UPDATE consolidated_memories_v2 SET statement='Text can change without losing the measured outcome.' WHERE id=1;
    INSERT INTO consolidated_memories_v2(subject,statement,category,status,confidence) VALUES
     ('sketch:1','Draw the open-grass sketch.','experience','established',0.9),
     ('sketch:2','Draw the open-grass sketch.','experience','established',0.9),
     ('sketch:3','Draw the open-grass sketch.','experience','established',0.9);`);
  await worker.tick(env,true);
  const prompt=JSON.parse(requests.at(-1).input.split("\n\n")[1]);
  assert.equal(prompt.needsPercent.fullness,0);
  assert.equal(prompt.recentMemories.length,3);
  assert.equal(prompt.recentMemories[0].id,1);
  assert.match(prompt.recentMemories[0].statement,/Ate amber fruit.*\+35 percentage points/);
  assert.deepEqual(prompt.recentMemories[0].evidenceIds,[episode.event_id]);
  assert.equal(reviews,1);
});

test("concurrent reviews deduplicate and failed reviews retain their cursor",async t=>{
  const {DB,sqlite}=isolatedWorld();
  const env=envFor(DB);
  const write=sqlite.prepare("INSERT INTO events(kind,action,content) VALUES(?,?,?)");
  const addBatch=()=>{
    for(let i=0;i<6;i++)write.run("tool","SELL_ITEM_OK","Verified sale for coins");
  };
  addBatch();
  let fail=true, calls=0;
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    calls++;
    if(fail)return Response.json({}, {status:503});
    const {experiences}=JSON.parse(JSON.parse(init.body).messages[1].content);
    const id=experiences[0].id;
    return review([{operation:"update",kind:"semantic",subject:"store:sale",category:"experience",
      statement:calls===2?"A sale earned coins on this visit.":"A sale depends on the item offered.",
      confidence:0.55,evidenceIds:[id],contradicts:calls===2?[]:[id]}]);
  });
  const cursor=()=>sqlite.prepare("SELECT last_event_id FROM personal_memory_cursor").get().last_event_id;
  const before=cursor();
  await assert.rejects(worker.consolidatePersonalExperiences(env),/HTTP 503/);
  assert.equal(cursor(),before);
  fail=false;
  await Promise.all([worker.consolidatePersonalExperiences(env),worker.consolidatePersonalExperiences(env)]);
  assert.equal(calls,2);
  assert.ok(cursor()>before);
  addBatch();
  await worker.consolidatePersonalExperiences(env);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM consolidated_memories_v2").get().n,1);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM memory_evidence_v2 WHERE relationship='contradicts_prior'").get().n,1);
});

test("journey distinguishes invalid and blocked coordinates and resumes to an accessible object tile",async t=>{
  const {DB,sqlite}=isolatedWorld();
  const now=new Date();
  const from={x:4,y:4};
  assert.throws(()=>worker.travelDestination(0,1),/invalid_coordinates/);
  assert.throws(()=>worker.travelDestination(17,1),/invalid_coordinates/);
  assert.deepEqual(worker.travelDestination(1,16),{x:0,y:15});
  await assert.rejects(worker.beginJourney(DB,from,{x:-1,y:0}),/invalid_coordinates/);
  await assert.rejects(worker.beginJourney(DB,from,{x:1,y:1}),/blocked_destination/);
  await assert.rejects(worker.beginJourney(DB,from,{x:1,y:1}),/blocked_destination/);
  await assert.rejects(worker.beginJourney(DB,from,from),/already_at_destination/);
  await assert.rejects(worker.beginJourney(DB,{x:1,y:1},from),/unreachable_destination/);
  const adjacent=await worker.beginJourney(DB,from,{x:4,y:3},now);
  assert.equal(adjacent.length,2);
  await assert.rejects(worker.beginJourney(DB,from,{x:3,y:4}),/conflicting_journey_state/);
  const after=ms=>new Date(+now+ms);
  assert.equal((await worker.advanceJourney(DB,after(1500))).status,"completed");
  const route=await worker.beginJourney(DB,{x:4,y:3},{x:1,y:2},after(1500));
  assert.ok(route.length>2);
  await worker.pauseJourney(DB,after(3000));
  assert.equal((await worker.advanceJourney(DB,after(8000))).status,"paused");
  await worker.resumeJourney(DB,after(8000));
  assert.equal((await worker.advanceJourney(DB,after(30000))).status,"completed");
  assert.deepEqual({...sqlite.prepare("SELECT x,y FROM world_position").get()},{x:1,y:2});
  t.mock.method(globalThis,"fetch",async()=>decision("inspect",{direction:"north"}));
  assert.match((await worker.tick(envFor(DB),true)).toolOutcome,/INSPECT OK: tree_001/);
});

test("scheduled memory review stores verified learning while decisions are asleep",async t=>{
 const {DB,sqlite}=isolatedWorld();
 t.mock.timers.enable({apis:["Date"],now:new Date("2026-12-05T00:05:00Z")});
 for(let i=0;i<6;i++)sqlite.prepare("INSERT INTO events(kind,action,content) VALUES('tool','SELL_ITEM_OK',?)").run("Verified sale "+i);
 const provider=t.mock.method(globalThis,"fetch",async(url,init)=>{
  assert.match(String(url),/chat\/completions$/);
  const {experiences}=JSON.parse(JSON.parse(init.body).messages[1].content);
  const result=review([{operation:"create",kind:"semantic",subject:"store:sale",category:"experience",
   statement:"I sold produce at the shop.",confidence:0.65,evidenceIds:[experiences[0].id],contradicts:[]}]);
  return Response.json({...await result.json(),usage:{prompt_tokens:1000,completion_tokens:100}});
 });
 const env={...envFor(DB),API_BUDGET_ENABLED:"true",MEMORY_DAILY_LIMIT_MICROPOUNDS:"50000",MEMORY_MONTHLY_LIMIT_MICROPOUNDS:"1500000",WORLD_INTERNAL_SECRET:"test-owner"};
 const tasks=[];
 await worker.default.scheduled({scheduledTime:Date.now()},env,{waitUntil(p){tasks.push(p);}});
 await Promise.all(tasks);
 assert.equal(provider.mock.callCount(),1);
 assert.equal(sqlite.prepare("SELECT subject FROM consolidated_memories_v2").get().subject,"store:sale");
 assert.ok(sqlite.prepare("SELECT last_event_id AS id FROM personal_memory_cursor").get().id>0);
 assert.deepEqual({...sqlite.prepare("SELECT purpose,status FROM api_budget_calls").get()},{purpose:"memory",status:"settled"});
 const response=await worker.default.fetch(new Request("https://local.test/budget",{headers:{Authorization:"Bearer test-owner"}}),env,{});
 const budget=await response.json();
 assert.equal(budget.dailyMicropounds,0);
 assert.equal(budget.memory.dailyMicropounds,188);
 assert.equal(budget.memory.dailyLimit,50000);
});

test("Nimo receives measured movement and inspection effects without being forced to change goals",async t=>{
  const {DB,sqlite}=isolatedWorld();
  const goal="Notice a new nearby natural feature.";
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?) WHERE id=1").run(goal);
  const requests=[];
  let action=["travel_to",{x:2,y:3}];
  const provider=t.mock.method(globalThis,"fetch",async (url,init)=>{
    assert.match(String(url),/\/responses$/);
    const request=JSON.parse(init.body);
    requests.push(request);
    return decision(action[0],{goal,...action[1]});
  });
  const env={DB,OPENAI_API_KEY:"mock",OPENAI_MODEL:"gpt-6-luna",INTENTION_PROGRESS:"true",COMPACT_CONTEXT:"true"};
  const progress=()=>JSON.parse(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state).intentionProgress;
  const last=()=>progress().attempts.at(-1);
  const episodes=()=>sqlite.prepare("SELECT e.action,m.outcome_json FROM episodic_memory m JOIN events e ON e.id=m.event_id ORDER BY e.id").all();
  const tick=async()=>assert.equal((await worker.tick(env,true)).status,"ok");
  await tick();
  assert.equal(last().effect.destination,"first_visit");
  assert.equal(episodes().at(-1).action,"TRAVEL_OK");
  assert.equal(JSON.parse(episodes().at(-1).outcome_json).effect.destination,"first_visit");

  action=["inspect",{direction:"north"}];
  await tick();
  assert.equal(last().effect.comparison,"first");
  await tick();
  assert.equal(last().effect.comparison,"unchanged");
  assert.equal(last().status,"unchanged");

  // Repeat valid but familiar moves now that beside-object no-ops are not offered.
  for(let i=0;i<6;i++){
    action=["travel_to",i%2===0?{x:5,y:5}:{x:2,y:3}];
    await tick();
    assert.equal(last().effect.destination,"revisit");
    assert.notDeepEqual(last().effect.from,last().effect.to);
  }
  assert.equal(progress().familiarExplorationAttempts,7);
  assert.equal(progress().attempts.length,5);

  action=["travel_to",{x:5,y:5}];
  await tick();
  assert.match(requests.at(-1).input,/"reviewSuggested":true/);
  assert.equal(last().effect.destination,"revisit");

  action=["travel_to",{x:5,y:6}];
  await tick();
  assert.equal(last().effect.destination,"first_visit");
  assert.equal(progress().familiarExplorationAttempts,0);
  assert.equal(JSON.parse(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state).currentGoal,goal);
  assert.equal(provider.mock.callCount(),11);
});

test("historical recall keeps journal and learned facts but excludes archived documents",async t=>{
 const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
 sqlite.exec(`INSERT INTO documents(path,content,revision) VALUES('flowers.txt','purple flowers old note',4);
 INSERT INTO events(kind,action,content) VALUES('thought','WRITE_JOURNAL','Purple flowers looked beautiful; I added robots.txt to the Crop Timer website.'),('tool','WRITE_OK','WRITE OK: flowers.txt revision 4');
 INSERT INTO consolidated_memories_v2(subject,statement,category,status,confidence) VALUES('writing:flowers','Revise flowers.txt','experience','established',0.9),('flowers:colour','Purple flowers observed.','experience','established',0.9);`);
 const old=await worker.searchHistoricalMemory(DB,"purple flowers");
 assert.ok(old.some(h=>h.source==="document"));
 const hits=await worker.searchHistoricalMemory(DB,"purple flowers",false);
 assert.ok(hits.some(h=>h.source==="journal"&&h.text.includes("robots.txt")));
 assert.ok(hits.some(h=>h.source==="memory"&&h.text.includes("Purple flowers observed")));
 assert.doesNotMatch(JSON.stringify(hits),/flowers\.txt|WRITE_OK|old note|writing:flowers/);
});

test("memory review receives filename mentions from journal entries but not archived note receipts",async t=>{
 t.mock.timers.enable({apis:["Date"],now:new Date("2026-12-22T13:00:00.000Z")});
 const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
 sqlite.exec(`INSERT INTO events(kind,action,content,created_at) VALUES
 ('thought','WRITE_JOURNAL','I added robots.txt to the Crop Timer website','2026-12-22T12:10:00.000Z'),
 ('tool','WRITE_OK','Archived note sentinel: old.txt','2026-12-22T12:11:00.000Z');`);
 const provider=t.mock.method(globalThis,"fetch",async(_url,init)=>{
  const {experiences}=JSON.parse(JSON.parse(init.body).messages[1].content);
  assert.ok(experiences.some(e=>e.action==="WRITE_JOURNAL"&&e.text.includes("robots.txt")&&!e.verified));
  assert.ok(!experiences.some(e=>e.action==="WRITE_OK"||e.text.includes("Archived note sentinel")));
  return review([]);
 });
 await worker.consolidatePersonalExperiences({...envFor(DB),DOCUMENT_ACTIONS_ENABLED:"false"},
  new Date("2026-12-22T13:00:00.000Z"),"2026-12-22T12:00:00.000Z");
 assert.equal(provider.mock.callCount(),1);
});

test("Terra Low reviews all 48 active slots within the unchanged memory budget",async t=>{
 const {DB,sqlite}=isolatedWorld();
 t.after(()=>sqlite.close());
 const now=new Date();
 const add=sqlite.prepare("INSERT INTO consolidated_memories_v2(subject,statement,category,status,confidence,updated_at) VALUES(?,?,?,?,?,?)");
 for(let i=1;i<=48;i++)add.run("garden:lesson_"+i,("An independently useful observation "+i+". ").repeat(15).slice(0,380),"experience","established",0.8,new Date(+now+i*1000).toISOString());
 add.run("garden:archived","This previously retired observation is preserved.","experience","retired",0.7,now.toISOString());
 add.run("oracle:reference","Research remains separate.","knowledge","established",0.8,now.toISOString());
 const old=sqlite.prepare("SELECT id FROM consolidated_memories_v2 WHERE subject='garden:lesson_1'").get().id;
 for(let i=0;i<24;i++)sqlite.prepare("INSERT INTO events(kind,action,content) VALUES('thought','THINK',?)").run(("I considered testing the garden lesson again. ").repeat(10));
 const requests=[];
 const provider=t.mock.method(globalThis,"fetch",async(url,init)=>{
  assert.match(String(url),/chat\/completions$/);
  const request=JSON.parse(init.body);requests.push(request);
  assert.equal(request.model,"gpt-6.1-terra");assert.equal(request.reasoning_effort,"low");
  assert.equal(request.max_completion_tokens,1800);assert.equal(request.temperature,undefined);
  const batch=JSON.parse(request.messages[1].content);
  assert.equal(batch.existingMemories.length,48);
  assert.equal(batch.experiences.length,24);
  assert.ok(batch.existingMemories.some(m=>m.subject==="garden:lesson_1"));
  assert.ok(!batch.existingMemories.some(m=>m.subject==="garden:archived"||m.category==="knowledge"));
  const reply=review([{operation:"update",kind:"reflective",subject:"garden:lesson_1",category:"experience",
   statement:"I considered testing the garden lesson again to clarify what I learned.",confidence:0.8,evidenceIds:[batch.experiences[0].id],contradicts:[]}]);
  return Response.json({...await reply.json(),usage:{prompt_tokens:7000,completion_tokens:300}});
 });
 const env={...envFor(DB),MEMORY_MODEL:"gpt-6.1-terra",API_BUDGET_ENABLED:"true",MEMORY_DAILY_LIMIT_MICROPOUNDS:"200000",MEMORY_MONTHLY_LIMIT_MICROPOUNDS:"6200000",WORLD_INTERNAL_SECRET:"test-owner"};
 const result=await worker.consolidatePersonalExperiences(env,now);
 assert.equal(result.stored,1);
 assert.equal(provider.mock.callCount(),1);
 assert.equal(sqlite.prepare("SELECT id FROM consolidated_memories_v2 WHERE subject='garden:lesson_1'").get().id,old);
 assert.equal(sqlite.prepare("SELECT count(*) n FROM consolidated_memories_v2 WHERE category!='knowledge' AND status!='retired'").get().n,48);
 assert.equal(sqlite.prepare("SELECT count(*) n FROM consolidated_memories_v2").get().n,50);
 const call=sqlite.prepare("SELECT model,purpose,status,reserved,charged FROM api_budget_calls").get();
 assert.equal(call.model,"gpt-6.1-terra");assert.equal(call.purpose,"memory");assert.equal(call.status,"settled");
 assert.equal(call.charged,10625);assert.ok(call.reserved<200000);
 const res=await worker.default.fetch(new Request("https://local.test/memories",{headers:{Authorization:"Bearer test-owner"}}),env,{});
 const data=await res.json();
 assert.equal(data.limit,48);assert.equal(data.memories.length,48);
});

test("Ember High memory uses the same schema and budget with no OpenAI credential transport",async t=>{
 const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
 const now=new Date();
 for(let i=0;i<6;i++)sqlite.prepare("INSERT INTO events(kind,action,content) VALUES('thought','THINK',?)").run("Consider the garden's flowers.");
 const openai=t.mock.method(globalThis,"fetch",async()=>{throw Error("Unexpected external request");});
 const env={...envFor(DB),MEMORY_MODEL:"meta/muse-ember-1.1",MEMORY_REASONING_EFFORT:"high",API_BUDGET_ENABLED:"true",
  MEMORY_DAILY_LIMIT_MICROPOUNDS:"200000",MEMORY_MONTHLY_LIMIT_MICROPOUNDS:"6200000",
  AI:{run:async(model,input,options)=>{
   assert.equal(model,"meta/muse-ember-1.1");assert.equal(input.model,undefined);
   assert.equal(input.reasoning_effort,"high");assert.equal(input.max_completion_tokens,4000);
   assert.equal(input.response_format.json_schema.name,"nimo_personal_memory_review");
   assert.equal(options.gateway.collectLog,false);
   const eventId=JSON.parse(input.messages[1].content).experiences[0].id;
   const result=review([{operation:"create",kind:"reflective",subject:"flowers:interest",category:"experience",statement:"I considered investigating garden flowers.",confidence:0.7,evidenceIds:[eventId],contradicts:[]}]);
   return {...await result.json(),usage:{prompt_tokens:1000,completion_tokens:100,prompt_tokens_details:{cached_tokens:500}}};
  }}};
 const out=await worker.consolidatePersonalExperiences(env,now);
 assert.equal(out.stored,1);assert.equal(openai.mock.callCount(),0);
 const call=sqlite.prepare("SELECT model,purpose,status,charged FROM api_budget_calls").get();
 assert.deepEqual({...call},{model:"meta/muse-ember-1.1",purpose:"memory",status:"settled",charged:94});
});
