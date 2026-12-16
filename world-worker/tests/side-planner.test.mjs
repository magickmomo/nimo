import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
const {acceptPlan,activePlan,plannerStreak,plannerTrigger,runReplayPlanner}=await importTypeScript(new URL("../src/decision/side-planner.ts",import.meta.url));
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
  const prior=await runReplayPlanner(()=>draft,input,undefined,when,false);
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
  const bad=await runReplayPlanner(()=>{throw Error("unavailable");},input,prior,after,false);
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
      ?{now:{choice:{action:"rest"},goal:aim,intentDisposition:"keep"},next:[],doneWhen:draft.criteria}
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
  assert.equal(state().planner.active,null);
  assert.deepEqual(requests[0].tools,requests[1].tools);
  assert.deepEqual(requests[0].input[0],requests[1].input[0]);
  assert.equal(requests.length,2);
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
