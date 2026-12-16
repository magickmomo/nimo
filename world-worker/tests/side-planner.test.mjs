import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
const {acceptPlan,activePlan,advancePlan,earlyCompletionHandoff,plannerStreak,plannerTrigger,runReplayPlanner}=await importTypeScript(new URL("../src/decision/side-planner.ts",import.meta.url));
const {solPlanner,solPayload,SOL_PLANNER_OUTPUT_TOKENS}=await importTypeScript(new URL("../src/decision/sol-planner.ts",import.meta.url));
const {WORLD_OBJECTS}=await importTypeScript(new URL("../../shared/world-model/world-map.ts",import.meta.url));
const {tick}=await loadWorldWorker();
const when=new Date("2026-12-16T08:00:00Z");
const aim="Take one quiet rest at the nook";
const draft={goal:aim,criteria:{outcomes:["rest"],stopAfter:5,at:null},projectId:null,nextStep:"Walk to the nook, then sit once.",lesson:null,lessonEvidenceId:null};
const input={trigger:"no_active_plan",goal:null,previousGoal:null,fullness:80,coins:8,projects:[],receipts:[{id:42,event:"RESTED",outcome:"Rested."}],outcomeEvidence:[],lastOutcome:null,previousPlan:null};

test("a lesson must cite a real receipt and project IDs must be active",()=>{
  assert.ok(acceptPlan(draft,input,when));
  assert.equal(acceptPlan({...draft,projectId:7},input,when),null);
  assert.equal(acceptPlan({...draft,lesson:"One rest worked.",lessonEvidenceId:999},input,when),null);
  assert.equal(acceptPlan({...draft,lesson:"One rest worked.",lessonEvidenceId:42},input,when).lessonEvidenceId,42);
});
test("triggers fire on boundaries, not on routine turns, and old plans expire",async()=>{
  const prior=await runReplayPlanner(()=>draft,input,undefined,when);
  const after=new Date(when.getTime()+16*60000);
  const common={now:after,prior,projectCompleted:false,streak:0,previousStreak:0};
  assert.equal(plannerTrigger(common),null);
  assert.equal(plannerTrigger({...common,projectCompleted:true}),"project_completed");
  assert.equal(plannerTrigger({...common,streak:3,previousStreak:2}),"three_turns_without_progress");
  assert.equal(plannerTrigger({...common,streak:4,previousStreak:3,prior:{...prior,lastReason:"three_turns_without_progress"}}),null);
  assert.equal(plannerStreak(aim,aim,2,"PROJECT_NOTES_EDITED"),3);
  assert.equal(plannerStreak(aim,aim,2,"RESTED"),0);
  assert.equal(plannerTrigger({...common,resolution:{goal:aim,status:"stalled",evidence:[],tick:5}}),"goal_set_aside");
  assert.equal(plannerTrigger({...common,now:new Date("2026-12-17T08:01:00Z")}),"start_of_day");
  assert.equal(activePlan(prior,new Date("2026-12-17T08:00:00Z")),null);
  assert.equal(plannerTrigger({...common,now:when,projectCompleted:true}),null);
  const bad=await runReplayPlanner(()=>{throw Error("unavailable");},input,prior,after);
  assert.equal(bad.active.goal,aim);
});
test("real Worker commits the action first; Luna receives the mock Sol plan only in the dynamic tail",async t=>{
  t.mock.timers.enable({apis:["Date"],now:when});
  const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
  const env={DB,OPENAI_API_KEY:"offline",OPENAI_MODEL:"gpt-6-luna",BOUNDED_GOALS:"true",
    INTEGRATED_ACTION_QUEUE:"true",ACTION_SEQUENCES:"true",INTENTION_PROGRESS:"true",EVIDENCE_IDS_IN_CONTEXT:"true",
    STRUCTURED_THINKING:"true",COMPACT_CONTEXT:"true",WORLD_PROMPT_CACHE_PILOT:"true"};
  const nook=WORLD_OBJECTS.find(o=>o.id==="garden_nook_001");
  sqlite.prepare("UPDATE world_position SET x=?,y=?").run(nook.x,nook.y+1);
  const state=()=>JSON.parse(sqlite.prepare("SELECT state FROM world").get().state);
  const bytes=new TextEncoder().encode("Stable test world instructions.");
  const file=readFileSync(new URL("../src/decision/world-prompt-pilot.ts",import.meta.url),"utf8");
  const digest=Buffer.from(file.match(/DIGEST="([a-f0-9]{64})"/)[1],"hex");
  t.mock.method(crypto.subtle,"digest",async()=>digest.buffer.slice(digest.byteOffset,digest.byteOffset+digest.byteLength));
  env.ARCHIVES={get:async()=>({size:bytes.length,arrayBuffer:async()=>bytes.buffer}),put:async()=>{}};
  const seen=[];
  const options={planner:solPlanner(async body=>{
    const p=JSON.parse(body);
    assert.equal(p.model,"gpt-6-sol");
    assert.equal(p.max_output_tokens,SOL_PLANNER_OUTPUT_TOKENS);
    assert.deepEqual(p.tools.map(tool=>tool.name),["record_plan"]);
    const x=JSON.parse(p.input[1].content);
    seen.push({input:x,tick:state().tickCount});
    return Response.json({status:"completed",output:[{type:"function_call",name:"record_plan",
      arguments:JSON.stringify(seen.length===1?draft:null)}]});
  })};
  const requests=[];
  t.mock.method(globalThis,"fetch",async (url,req)=>{
    assert.equal(String(url),"https://api.openai.com/v1/responses");
    const p=JSON.parse(req.body);
    requests.push(p);
    assert.equal(p.model,"gpt-6-luna");
    const context=JSON.parse(p.input[2].content);
    assert.equal(context.plan?.goal,requests.length===2?aim:undefined);
    const response=requests.length===2
      ?{now:{choice:{action:"rest"},goal:"Sit for a while by the garden nook",intentDisposition:"keep"},next:[],doneWhen:draft.criteria}
      :{now:{action:"remember",text:"A quiet start.",intentDisposition:"keep"},next:[],doneWhen:null};
    return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify(response)}]});
  });
  assert.equal((await tick(env,true,options)).status,"ok");
  assert.equal(seen.length,1);assert.equal(seen[0].tick,1);assert.equal(state().currentGoal,null);
  assert.equal(state().planner.active.goal,aim);
  t.mock.timers.tick(16*60000);
  assert.equal((await tick(env,true,options)).status,"ok");
  assert.equal(seen.length,2);assert.equal(seen[1].tick,2);
  assert.equal(seen[1].input.trigger,"goal_closed");
  assert.ok(seen[1].input.receipts.some(r=>r.event==="RESTED"));
  assert.equal(state().lastBoundedGoal.status,"completed");
  assert.notEqual(state().lastBoundedGoal.goal,aim);
  assert.equal(state().planner.active,null);
  assert.deepEqual(requests[0].tools,requests[1].tools);
  assert.deepEqual(requests[0].input[0],requests[1].input[0]);
  assert.equal((await tick(env,true,options)).status,"ok");
  assert.equal(requests.length,3);
  assert.equal(seen.length,2,"cooldown must not replan on the next action");
});


test("Sol parser refuses multiple functions, malformed replies and unsupported model IDs",async()=>{
  const call={type:"function_call",name:"record_plan",arguments:JSON.stringify(draft)};
  for(const response of [
    {status:"incomplete",output:[call]},
    {status:"completed",output:[call,call]},
    {status:"completed",output:[{...call,name:"travel_to"}]},
    {status:"completed",output:[{...call,arguments:"not JSON"}]},
  ]){
    let requests=0;
    const planner=solPlanner(async()=>{requests++;return Response.json(response);});
    assert.equal(await planner(input),null);
    assert.equal(requests,1,"no retry");
  }
  assert.throws(()=>solPayload(input,"not-an-approved-planner"),/Only the two pinned trial models/);
  assert.throws(()=>solPayload({...input,outcomeEvidence:["x".repeat(12000)]}),/too large/);
});

test("a plan advances in order on distinct receipts, including any final tile constraint",async()=>{
  const plan={...draft,criteria:{outcomes:["finish_sketch","hang_art","hang_art"],stopAfter:5,at:{x:4,y:5}}};
  let state=await runReplayPlanner(()=>plan,input,undefined,when);
  const step=(id,event,x=4)=>{
    const {resolution,...next}=advancePlan(state,when,{id,event,position:{x,y:5}},7);
    state={...state,...next};
    return resolution;
  };
  assert.equal(step(1,"GALLERY_ARTWORK_HUNG"),undefined);
  assert.deepEqual(state.receiptIds,[]);
  assert.equal(step(2,"SKETCH_FINISHED"),undefined);
  assert.equal(step(3,"GALLERY_ARTWORK_HUNG"),undefined);
  assert.equal(step(3,"GALLERY_ARTWORK_HUNG"),undefined,"cannot reuse the same receipt");
  assert.equal(step(4,"GALLERY_ARTWORK_HUNG",6),undefined,"wrong final tile");
  assert.deepEqual(state.receiptIds,[2,3]);
  assert.deepEqual(step(5,"GALLERY_ARTWORK_HUNG")?.evidence,[2,3,5]);
  assert.equal(state.active,null);
});

const {GALLERY_WALL}=await importTypeScript(new URL("../../shared/world-model/gallery-wall.ts",import.meta.url));
const {TERMINAL}=await importTypeScript(new URL("../../shared/world-model/terminal.ts",import.meta.url));

for(const scenario of ["failed_hang","successful_hang","terminal_walk","terminal_save"]) {
  test("real Worker: plan retirement depends on a committed receipt ("+scenario+")",async t=>{
    t.mock.timers.enable({apis:["Date"],now:when});
    const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
    const coding=scenario.startsWith("terminal");
    const target=coding?TERMINAL:GALLERY_WALL;
    const plan={...draft,goal:coding?"Save a private garden clock draft":"Put one finished drawing on the wall",
      criteria:{outcomes:[coding?"code_draft":"hang_art"],stopAfter:5,at:null}};
    const prior=await runReplayPlanner(()=>plan,input,undefined,when);
    sqlite.prepare("UPDATE world SET state=json_set(state,'$.planner',json(?))").run(JSON.stringify(prior));
    sqlite.prepare("UPDATE world_position SET x=?,y=?").run(target.x,target.y+(scenario==="terminal_walk"?2:1));
    if(!coding)sqlite.exec("INSERT INTO nimo_sketchbook VALUES(1,'2026-12-14','fixture'); INSERT INTO nimo_sketches(title,intention,status,stroke_count,strokes_json) VALUES('Study','Hang','finished',1,'[]');");
    const env={DB,OPENAI_API_KEY:"offline",OPENAI_MODEL:"gpt-6-luna",BOUNDED_GOALS:"true",
      INTEGRATED_ACTION_QUEUE:"true",ACTION_SEQUENCES:"true",TERMINAL_ENABLED:"true",
      WORKSHOP_WRITER:{fetch:async()=>Response.json({status:"saved"})}};
    const expected=scenario==="successful_hang"||scenario==="terminal_save";
    let plannerCalls=0;
    const options={planner:()=>{plannerCalls++;return null;}};
    const state=()=>JSON.parse(sqlite.prepare("SELECT state FROM world").get().state);
    const captions=[];
    t.mock.method(globalThis,"fetch",async(_url,req)=>{
      const payload=JSON.parse(req.body);
      const json=payload.input.slice(payload.input.indexOf("\n\n")+2);
      captions.push(JSON.parse(json).plan?.goal);
      let now={action:"remember",text:"Pause to consider the next activity.",intentDisposition:"keep"};
      if(captions.length===1) {
        if(!coding) {
          now={action:"hang_artwork",sketchId:1,goal:null,intentDisposition:"keep"};
          if(scenario==="failed_hang")sqlite.exec("UPDATE nimo_sketches SET status='drawing' WHERE id=1");
        }else if(scenario==="terminal_walk"){
          now={action:"travel_to",x:target.x+1,y:target.y+2,goal:null,intentDisposition:"keep"};
        }else{
          now={action:"write_code_draft",slug:"garden-clock",indexHtml:"<h1>Garden clock</h1>",
            readme:"A garden clock",stylesheet:null,script:null,goal:null,intentDisposition:"keep"};
        }
      }
      return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now,next:[],doneWhen:null})}]});
    });
    const run=async()=>{
      const result=await tick(env,true,options);
      assert.equal(result.status,"ok",sqlite.prepare("SELECT content FROM events WHERE action='ERROR' ORDER BY id DESC LIMIT 1").get()?.content);
    };
    await run();
    assert.equal(state().planner.active?.goal,expected?undefined:plan.goal);
    const event={failed_hang:"WRITE_ERROR",successful_hang:"GALLERY_ARTWORK_HUNG",terminal_walk:"TRAVEL_OK",terminal_save:"TERMINAL_DRAFT_SAVED"}[scenario];
    assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE action=?").get(event).n,1);
    t.mock.timers.tick(2*60000);
    await run();
    assert.deepEqual(captions,[plan.goal,expected?undefined:plan.goal]);
    assert.equal(plannerCalls,0,"retirement must not require a planner call inside the cooldown");
  });
}

test("early handoff needs a verified completion, no current work, and an unused exception",async()=>{
  const prior=await runReplayPlanner(()=>draft,input,undefined,when);
  const now=new Date(when.getTime()+2*60000);
  const {resolution,...next}=advancePlan(prior,now,{id:42,event:"RESTED",position:{x:1,y:1}},2);
  const retired={...prior,...next};
  assert.ok(earlyCompletionHandoff(retired,now,resolution,null));
  assert.ok(!earlyCompletionHandoff(prior,now,resolution,null));
  assert.ok(!earlyCompletionHandoff(retired,now,resolution,aim));
  assert.ok(!earlyCompletionHandoff(retired,now,undefined,null));
  assert.ok(!earlyCompletionHandoff(retired,now,{...resolution,evidence:[]},null));
  assert.ok(!earlyCompletionHandoff(retired,now,{...resolution,status:"stalled"},null));
  const failed=await runReplayPlanner(()=>{throw Error("unavailable");},{...input,trigger:"goal_closed"},retired,now,true);
  assert.equal(failed.active,null);
  assert.equal(failed.lastEarlyHandoffAt,now.toISOString());
  assert.ok(!earlyCompletionHandoff(failed,new Date(now.getTime()+60000),resolution,null));
  const later=new Date(now.getTime()+15*60000);
  const recentNormal=await runReplayPlanner(()=>null,input,failed,new Date(later.getTime()-60000));
  assert.ok(earlyCompletionHandoff(recentNormal,later,resolution,null));
});

for (const enabled of [false,true]) test(`post-rest handoff replay: ${enabled?"immediate":"original cooldown"}`,async t=>{
  t.mock.timers.enable({apis:["Date"],now:when});
  const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
  const env={DB,OPENAI_API_KEY:"offline",OPENAI_MODEL:"gpt-6-luna",BOUNDED_GOALS:"true",
    INTEGRATED_ACTION_QUEUE:"true",ACTION_SEQUENCES:"true",INTENTION_PROGRESS:"true",EVIDENCE_IDS_IN_CONTEXT:"true",
    STRUCTURED_THINKING:"true",COMPACT_CONTEXT:"true",WORLD_PROMPT_CACHE_PILOT:"true"};
  const nook=WORLD_OBJECTS.find(o=>o.id==="garden_nook_001");
  sqlite.prepare("UPDATE world_position SET x=?,y=?").run(nook.x,nook.y+1);
  const state=()=>JSON.parse(sqlite.prepare("SELECT state FROM world").get().state);
  const bytes=new TextEncoder().encode("Stable test world instructions.");
  const file=readFileSync(new URL("../src/decision/world-prompt-pilot.ts",import.meta.url),"utf8");
  const digest=Buffer.from(file.match(/DIGEST="([a-f0-9]{64})"/)[1],"hex");
  t.mock.method(crypto.subtle,"digest",async()=>digest.buffer.slice(digest.byteOffset,digest.byteOffset+digest.byteLength));
  env.ARCHIVES={get:async()=>({size:bytes.length,arrayBuffer:async()=>bytes.buffer}),put:async()=>{}};
  const nextPlan={...draft,goal:"Finish a new sketch",criteria:{outcomes:["finish_sketch"],stopAfter:5,at:null},nextStep:"Open the sketchbook."};
  const seen=[];
  const options={...(enabled?{immediateCompletionHandoff:true}:{}),planner:solPlanner(async body=>{
    const p=JSON.parse(body);
    assert.equal(p.model,"gpt-6-sol");
    assert.equal(p.max_output_tokens,SOL_PLANNER_OUTPUT_TOKENS);
    assert.deepEqual(p.tools.map(tool=>tool.name),["record_plan"]);
    const x=JSON.parse(p.input[1].content);
    seen.push({input:x,tick:state().tickCount});
    return Response.json({status:"completed",output:[{type:"function_call",name:"record_plan",
      arguments:JSON.stringify(seen.length===1?draft:nextPlan)}]});
  })};
  const requests=[];
  t.mock.method(globalThis,"fetch",async (url,req)=>{
    assert.equal(String(url),"https://api.openai.com/v1/responses");
    const p=JSON.parse(req.body);
    requests.push(p);
    assert.equal(p.model,"gpt-6-luna");
    const context=JSON.parse(p.input[2].content);
    assert.equal(context.plan?.goal,requests.length===2?aim:requests.length===3&&enabled?nextPlan.goal:undefined);
    const response=requests.length===2
      ?{now:{choice:{action:"rest"},goal:"Sit for a while by the garden nook",intentDisposition:"keep"},next:[],doneWhen:draft.criteria}
      :{now:{action:"remember",text:"A quiet start.",intentDisposition:"keep"},next:[],doneWhen:null};
    return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify(response)}]});
  });
  assert.equal((await tick(env,true,options)).status,"ok");
  assert.equal(seen.length,1);assert.equal(seen[0].tick,1);assert.equal(state().currentGoal,null);
  assert.equal(state().planner.active.goal,aim);
  t.mock.timers.tick(2*60000);
  assert.equal((await tick(env,true,options)).status,"ok");
  assert.equal(seen.length,enabled?2:1);
  if(enabled){
    assert.equal(seen[1].tick,2);
    assert.equal(seen[1].input.trigger,"goal_closed");
    assert.ok(seen[1].input.receipts.some(r=>r.event==="RESTED"));
  }
  assert.equal(state().lastBoundedGoal.status,"completed");
  assert.notEqual(state().lastBoundedGoal.goal,aim);
  assert.equal(state().planner.active?.goal,enabled?nextPlan.goal:undefined);
  assert.equal(state().currentGoal,null);
  assert.deepEqual(requests[0].tools,requests[1].tools);
  assert.deepEqual(requests[0].input[0],requests[1].input[0]);
  assert.equal((await tick(env,true,options)).status,"ok");
  assert.equal(requests.length,3);
  assert.equal(seen.length,enabled?2:1,"no further planner call on a routine action");
  assert.deepEqual(requests[1].input[0],requests[2].input[0]);
});
