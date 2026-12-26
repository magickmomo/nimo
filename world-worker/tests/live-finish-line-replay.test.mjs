import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";

const {tick}=await loadWorldWorker();
const {beginSketch,drawStrokes}=await importTypeScript(new URL("../src/sketchbook.ts",import.meta.url));
const {WORLD_OBJECTS}=await importTypeScript(new URL("../../shared/world-model/world-map.ts",import.meta.url));

// Reconstructed from the audited live goal and action, not a full world snapshot.
const scenarios=[
  {name:"19:00 sketch control",kind:"sketch",status:"finished",stroke:true,enabled:false},
  {name:"19:00 sketch with finish line",kind:"sketch",status:"finished",stroke:true,enabled:true,closes:true},
  {name:"abandoning a sketch is not finishing",kind:"sketch",status:"abandoned",stroke:true,enabled:true},
  {name:"an empty sketch cannot close the goal",kind:"sketch",status:"finished",stroke:false,enabled:true},
  {name:"a completion claim without a finish line is not enough",kind:"sketch",status:"finished",stroke:true,enabled:true,supply:false},
  {name:"19:46 pause control",kind:"rest",enabled:false},
  {name:"19:46 pause with finish line",kind:"rest",enabled:true,closes:true},
];

for (const testCase of scenarios) test(testCase.name,async t=>{
  const {kind,enabled,closes,status,stroke}=testCase;
  const isSketch=kind==="sketch";
  t.mock.timers.enable({apis:["Date"],now:new Date(isSketch?"2026-12-16T19:00:07.664Z":"2026-12-16T19:46:08.075Z")});
  const {DB,sqlite}=isolatedWorld();
  t.after(()=>sqlite.close());
  const env={DB,OPENAI_MODEL:"gpt-6-luna",OPENAI_API_KEY:"offline",BOUNDED_GOALS:enabled?"true":"false",
    ACTION_SEQUENCES:"true",INTEGRATED_ACTION_QUEUE:"true",INTENTION_PROGRESS:"true",EVIDENCE_IDS_IN_CONTEXT:"true",
    STRUCTURED_THINKING:"true",COMPACT_CONTEXT:"true",WORLD_PROMPT_CACHE_PILOT:"true",STABLE_TRAVEL_PILOT:"false",
    GOAL_REVIEW_PILOT_UNTIL:"2026-12-15T22:00:00Z"};
  const bytes=process.env.NIMO_TEST_WORLD_PROMPT
    ?Uint8Array.from(readFileSync(process.env.NIMO_TEST_WORLD_PROMPT))
    :new TextEncoder().encode("Stable fixture instructions for the garden.");
  if(!process.env.NIMO_TEST_WORLD_PROMPT){
    const text=readFileSync(new URL("../src/decision/world-prompt-pilot.ts",import.meta.url),"utf8");
    const digest=Uint8Array.from(Buffer.from(text.match(/DIGEST="([a-f0-9]{64})"/)[1],"hex"));
    t.mock.method(crypto.subtle,"digest",async()=>digest.buffer);
  }
  env.ARCHIVES={get:async()=>({size:bytes.length,arrayBuffer:async()=>bytes.buffer}),put:async()=>{}};
  const goal=isSketch?"Finish a simple sketch of the quiet garden nook."
    :"Pause after hanging the finished quiet garden nook sketch; leave the settled moment without inventing another task.";
  const state=()=>JSON.parse(sqlite.prepare("SELECT state FROM world").get().state);
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?,'$.lastTick',null), next_tick=?").run(goal,"2026-12-16T00:00:00Z");
  sqlite.exec("UPDATE world_settings SET hunger_rate=0");
  let sketchId;
  if(isSketch){
    sqlite.exec("INSERT INTO nimo_sketchbook VALUES(1,'2026-12-16','fixture')");
    await beginSketch(DB,"Quiet garden nook","Finish a small drawing of the nook.");
    sketchId=sqlite.prepare("SELECT id FROM nimo_sketches").get().id;
    if(stroke) await drawStrokes(DB,sketchId,[{points:[[10,10],[20,25]],color:"#556644",width:3}]);
  }else{
    const nook=WORLD_OBJECTS.find(o=>o.id==="garden_nook_001");
    sqlite.prepare("UPDATE world_position SET x=?,y=?").run(nook.x,nook.y+1);
  }
  const event=isSketch?"SKETCH_FINISHED":"RESTED", milestone=isSketch?"finish_sketch":"rest";
  let requestCount=0;
  t.mock.method(globalThis,"fetch",async(url,req)=>{
    assert.equal(String(url),"https://api.openai.com/v1/responses");
    const p=JSON.parse(req.body);
    assert.equal(p.model,"gpt-6-luna");
    assert.ok(p.prompt_cache_options,"uses the pinned full-world request path");
    const context=JSON.parse(p.input[2].content);
    assert.equal(context.goalCompletion,undefined,"expired review pilot stays off");
    assert.equal(context.plan,undefined,"no Sol plan or planner calls");
    const first=++requestCount===1;
    assert.equal(context.currentIntention,first||!closes?goal:null);
    if(!first&&closes)assert.equal(context.lastGoalResult.status,"completed");
    const choice=first?(isSketch?{action:"sketch",operation:"finish",target:sketchId,status}:{action:"rest"}):{action:"rest"};
    const now=!first&&isSketch?{action:"remember",text:"Pause and reassess.",intentDisposition:"keep"}:
      {choice,goal:first?goal:null,intentDisposition:first?"complete":"keep"};
    const args={now,
      next:[],doneWhen:first&&enabled&&testCase.supply!==false?{outcomes:[milestone],stopAfter:5,at:null}:null,
      ...(!enabled?{goalAssessment:null}:{})};
    return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify(args)}]});
  });
  assert.equal((await tick(env,false)).status,"ok");
  assert.equal(requestCount,1);
  assert.equal(state().currentGoal,closes?null:goal);
  if(isSketch){
    const row=sqlite.prepare("SELECT status FROM nimo_sketches WHERE id=?").get(sketchId);
    assert.equal(row.status,stroke?status:"drawing");
  }
  assert.equal(Boolean(sqlite.prepare("SELECT id FROM events WHERE action=?").get(event)),!isSketch||Boolean(stroke));
  if(closes){
    const receipt=sqlite.prepare("SELECT id FROM events WHERE action=? ORDER BY id DESC LIMIT 1").get(event);
    assert.deepEqual(state().lastBoundedGoal.evidence,[receipt.id]);
    assert.equal(state().lastBoundedGoal.status,"completed");
  }else assert.equal(state().lastBoundedGoal,undefined);
  const checkpoint=state().lastBoundedGoal;
  t.mock.timers.tick(180000);
  assert.equal((await tick(env,false)).status,"ok");
  assert.equal(requestCount,2);
  assert.deepEqual(state().lastBoundedGoal,checkpoint,"later rest cannot claim the old goal a second time");
});

