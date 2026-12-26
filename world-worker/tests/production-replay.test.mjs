import assert from "node:assert/strict";
import {test} from "node:test";
import {spawnSync} from "node:child_process";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {isolatedWorld} from "../scripts/isolated-world.mjs";
import {allowance,compare,replay} from "../scripts/production-replay.mjs";
import {metrics} from "../scripts/replay-metrics.mjs";

const capturedAt="2026-12-15T12:00:00.000Z";
function fixture(){
  const dir=mkdtempSync(join(tmpdir(),"replay-"));
  const {sqlite}=isolatedWorld();
  try{
    sqlite.prepare("UPDATE world SET next_tick=?,state=json_set(state,'$.lastTick',?,'$.emotions.hunger',0.1)").run(capturedAt,capturedAt);
    sqlite.exec(`UPDATE world_position SET x=4,y=4;
      UPDATE vending_state SET coins=20;
      INSERT INTO nimo_projects(title,objective,next_step,status) VALUES('private sentinel','research','Wait','paused');
      INSERT INTO events(kind,action,content) VALUES('tool','PICK_OK','private sentinel');`);
    const path=join(dir,"copy.db");
    sqlite.prepare("VACUUM INTO ?").run(path);
    const dump=spawnSync("python3",["-c","import sqlite3,sys; print('\\n'.join(sqlite3.connect(sys.argv[1]).iterdump()))",path],{encoding:"utf8"});
    assert.equal(dump.status,0);
    return dump.stdout;
  }finally{sqlite.close();rmSync(dir,{recursive:true,force:true});}
}
const sql=fixture();
// Pin the historical trial settings these fixtures exercise, independently of the live switch.
const testConfig=readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8")
  .replace(/^STABLE_TRAVEL_PILOT\s*=.*$/m,'STABLE_TRAVEL_PILOT = "true"')
  .replace(/^WORLD_PROMPT_CACHE_PILOT\s*=.*$/m,'WORLD_PROMPT_CACHE_PILOT = "false"');
test("unsupported non-pilot replay configuration still fails closed",async()=>{
  await assert.rejects(replay({sql,capturedAt,testConfig:testConfig.replace(
    'STABLE_TRAVEL_PILOT = "true"','STABLE_TRAVEL_PILOT = "false"')}),/Review replay budget hooks/);
});
test("50 production decisions preserve capture context, pacing, hunger and privacy",async()=>{
  const first=await replay({testConfig,sql,capturedAt,decisions:50});
  const second=await replay({testConfig,sql,capturedAt,decisions:2});
  assert.equal(first.stop,"complete");
  assert.equal(first.decisions,50);
  assert.equal(first.accepted,50);
  assert.equal(first.requests[0].projects,1);
  assert.equal(first.requests[0].fullness,90);
  assert.ok(first.requests[1].fullness<90);
  assert.equal(first.requests[1].seconds,120);
  assert.deepEqual(first.requests.slice(0,2),second.requests);
  assert.equal(first.microGBP,null);
  assert.ok(!JSON.stringify(first).includes("sentinel"));
});
test("automatic travel drains the queue without a second decision",async()=>{
  let context;
  const r=await replay({testConfig,sql,capturedAt,decisions:1,respond:req=>{
    context=JSON.parse(req.input.split("\n\n")[1]);
    return {now:{choice:{action:"ask_oracle",question:"What makes leaves green?"},goal:null,intentDisposition:"keep"},
      next:[],doneWhen:null,goalAssessment:null};
  }});
  assert.equal(context.currentIntention,null);
  assert.equal(context.goalCompletion.criteria,null);
  assert.equal(context.availability.travelIncluded.ask_oracle,"oracle_001");
  assert.equal(context.projects[0].title,"private sentinel");
  assert.equal(r.decisions,1);
  assert.deepEqual(r.steps.map(s=>[s.action,s.queued]),[["travel_to_object",false],["ask_oracle",true]]);
  assert.equal(r.milestones.oracleQueued,1);
});
test("sleep and cap guards fail closed",async()=>{
  const r=await replay({testConfig,sql,capturedAt:"2026-12-15T23:00:00Z"});
  assert.equal(r.stop,"sleeping");
  assert.equal(r.decisions,0);
  assert.throws(()=>allowance(0));
  const b=allowance(1);
  assert.ok(b.reserve(8000));
  assert.ok(!b.reserve(1));
  assert.throws(()=>b.settle(8001));
  b.settle(3000);
  assert.ok(!b.reserve(7001));
  assert.ok(b.reserve(7000));
  assert.equal(b.total,10000);
});
test("separate repeated actions, high-fullness meals, goal transitions and actual outputs",()=>{
  const m=metrics(["eat_item","eat_item","start_sketch","finish_sketch","ask_oracle"].map((action,i)=>({
    action,accepted:i!==4,fullness:i?85:45,change:["started",null,null,"completed"][i]})));
  assert.equal(m.repeated,1);
  assert.equal(m.highFullnessMeals,1);
  assert.equal(m.goals.started,1);
  assert.equal(m.goals.completed,1);
  assert.equal(m.outputs,1);
});

test("baseline gate skips unmatched variants and resets matching forks",async()=>{
  const opts={testConfig,sql,capturedAt,decisions:3};
  const miss=await compare(opts,"project-loop");
  assert.equal(miss.matched,false);
  assert.equal(miss.candidate,undefined);
  const hit=await compare(opts,"no-research-or-code");
  assert.equal(hit.matched,true);
  assert.equal(hit.comparable,false);
  assert.equal(hit.control.snapshot,hit.candidate.snapshot);
  assert.equal(hit.control.requests[0].fullness,hit.candidate.requests[0].fullness);
  assert.notEqual(hit.control.settings,hit.candidate.settings);
});

test("simulated budget waits advance without real timers or extra decisions",async t=>{
  t.mock.method(globalThis,"setTimeout",()=>{throw Error("Unexpected real cooldown");});
  const delayed=sql+"\nUPDATE world SET next_tick='2026-12-15T12:10:00.000Z', state=json_set(state,'$.budgetPause',json('{\"startedAt\":\"2026-12-15T12:00:00.000Z\",\"status\":\"paced\"}'));";
  const r=await replay({testConfig,sql:delayed,capturedAt,decisions:2});
  assert.equal(r.decisions,2);
  assert.ok(r.waits>0);
  assert.equal(r.requests[0].seconds,600);
});

test("simulated provider receives the unchanged request and settles within a shared cap",async t=>{
  const original=process.env.OPENAI_API_KEY;
  t.after(()=>{if(original===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=original;});
  process.env.OPENAI_API_KEY="mock";
  const sent=[];
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    sent.push({url,payload:JSON.parse(init.body)});
    return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({
      now:{action:"remember",text:"private sentinel",intentDisposition:"keep"},
      next:[],doneWhen:null,goalAssessment:null,
    })}],usage:{input_tokens:5000,output_tokens:80,input_tokens_details:{cached_tokens:1000}}});
  });
  const report=await compare({testConfig,sql,capturedAt,decisions:30,paidCapPence:3},"no-research-or-code");
  assert.equal(report.control.stop,"complete");
  assert.equal(report.candidate.stop,"cap");
  assert.equal(report.comparable,false);
  assert.ok(report.control.microGBP+report.candidate.microGBP<=30000);
  assert.equal(sent.length,report.control.decisions+report.candidate.decisions);
  assert.equal(sent[0].payload.model,"gpt-6-luna");
  assert.ok(sent[0].payload.input.includes("private sentinel"));
  assert.ok(!JSON.stringify(report).includes("private sentinel"));
});


test("current lean production config replays without the travel pilot or artificial meters",async()=>{
  const current=readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8");
  const report=await replay({testConfig:current,sql,capturedAt,decisions:2,respond:payload=>{
    const context=JSON.parse(payload.input.findLast(message=>message.role==="user").content);
    assert.equal(Object.hasOwn(context.needsPercent,"curiosity"),false);
    assert.equal(Object.hasOwn(context.needsPercent,"energy"),false);
    assert.ok(!JSON.stringify(payload.tools).includes('"rest"'));
    return {now:{action:"remember",text:"Offline replay probe",intentDisposition:"keep"},next:[],doneWhen:null};
  }});
  assert.equal(report.stop,"complete");
  assert.equal(report.decisions,2);
  assert.equal(report.accepted,2);
});


test("resume-copy reawakens only a copied manual pause and paused journey",async()=>{
  const current=readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8");
  const paused=sql+"\nUPDATE world_control SET autonomous_enabled=0 WHERE id=1; UPDATE world_journey SET status='paused',path='[{\"x\":4,\"y\":4},{\"x\":4,\"y\":5}]',step_index=0,started_at='2026-12-15T12:00:00.000Z',paused_at='2026-12-15T12:00:00.000Z' WHERE id=1;";
  const report=await replay({testConfig:current,sql:paused,capturedAt,decisions:2,resumeAwake:true,resumeCopy:true});
  assert.equal(report.initialJourney,"paused");
  assert.equal(report.initiallyEnabled,false);
  assert.equal(report.resumedManualCopy,true);
  assert.equal(report.stop,"complete");
  const unchanged=await replay({testConfig:current,sql:paused,capturedAt,decisions:2});
  assert.equal(unchanged.stop,"sleeping");
});


test("lean replay keeps safe rejection codes and recovers with the offered-action schema",async()=>{
  const current=readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8");
  const report=await replay({testConfig:current,sql,capturedAt,decisions:3,respond:(payload,n)=>{
    if(n===1)return {now:{choice:{action:"travel_to_object",objectId:"private-invalid-target"},goal:null,intentDisposition:"keep"},next:[],doneWhen:null};
    return {now:{action:"remember",text:"Offline replay probe",intentDisposition:"keep"},next:[],doneWhen:null};
  }});
  assert.equal(report.stop,"complete");
  assert.equal(report.rejected,1);
  assert.equal(report.requests[0].rejection.reasonCode,"plan_first_step_unavailable");
  assert.equal(report.requests[0].rejection.attemptedAction,"travel_to_object");
  assert.equal(report.requests[1].status,"ok");
  assert.ok(!JSON.stringify(report).includes("private-invalid-target"));
});

test("hourly pursuit reaches the real actor, rotates after an hour and stays private",async()=>{
  const current=readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8");
  let plans=0,seen=0;
  const report=await replay({testConfig:current,sql,capturedAt,decisions:32,arm:"hourly-pursuit",hourlyCadence:true,
    planRespond:payload=>{
      plans++;const ctx=JSON.parse(payload.input[1].content);
      if(plans===1)assert.equal(ctx.fullness,90);
      if(plans===2)assert.equal(ctx.previousPursuit.goal,"Inspect an object "+(plans-1));
      return {candidates:[{type:"interest",pursuit:"Explore",evidence:"Garden exists"}],selected:{type:"interest",goal:"Inspect an object "+plans,why:"Learn about the garden",successCriteria:["An inspection succeeds"],firstStep:"Travel to an object",completionProof:null}};
    },
    respond:payload=>{
      const ctx=JSON.parse(payload.input.findLast(m=>m.role==="user").content);
      assert.equal(ctx.hourlyPursuit.goal,"Inspect an object "+plans);seen++;
      return {now:{action:"remember",text:"Offline replay probe",intentDisposition:"keep"},next:[],doneWhen:null};
    }});
  assert.equal(report.stop,"complete");assert.equal(plans,2);assert.equal(seen,32);
  assert.equal(report.plans.length,2);assert.ok(!JSON.stringify(report).includes("Inspect an object"));
});

test("fulfilled hourly pursuit disappears from the real actor before the hour ends without another planner call",async()=>{
 const current=readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8");
 let plans=0;
 const report=await replay({testConfig:current,sql,capturedAt,decisions:4,arm:"hourly-pursuit",hourlyCadence:true,
   planRespond:()=>{plans++;return {candidates:[{type:"interest",pursuit:"Write a journal entry",evidence:"Garden exists"}],selected:{
     type:"interest",goal:"Write a journal entry",why:"Record a useful observation",successCriteria:["Journal entry added"],firstStep:"Write journal entry",
     completionProof:{events:[{action:"WRITE_JOURNAL",contains:null}],minimumFullness:null,minimumCoins:null,maximumBagUsed:null}}};},
   respond:(payload,n)=>{
     const ctx=JSON.parse(payload.input.findLast(m=>m.role==="user").content);
     if(n===1){assert.equal(ctx.hourlyPursuit.goal,"Write a journal entry");return {now:{action:"write_journal",text:"An observation.",intentDisposition:"keep"},next:[],doneWhen:null};}
     assert.equal(ctx.hourlyPursuit,undefined);assert.equal(ctx.currentIntention,null);
     if(n===2)return {now:{choice:{action:"travel_to_object",objectId:"invalid-retirement-check"},goal:null,intentDisposition:"keep"},next:[],doneWhen:null};
     return {now:{action:"remember",text:"Offline replay probe",intentDisposition:"keep"},next:[],doneWhen:null};
   }});
 assert.equal(report.stop,"complete");assert.equal(report.rejected,1);assert.equal(report.requests[1].status,"model_error");assert.equal(report.requests[2].status,"ok");assert.equal(plans,1);assert.equal(report.pursuitClosures.length,1);
 assert.equal(report.pursuitClosures[0].status,"completed");
});

test("world-editing A/B requires exactly 12 patches and retains the matched snapshot and hourly planner",async()=>{
  const rejected=await compare({sql,capturedAt,decisions:2},"world-editing");
  assert.deepEqual(rejected,{gate:"world-editing",matched:false,patchCount:5,reason:"expected 12 patches"});
  const twelve=sql+"\nUPDATE world_position SET x=10,y=4;\n"+Array.from({length:7},(_,i)=>
    "INSERT INTO wildflower_patches(id,x,y,blooms,planted_at) VALUES('wildflowers_fixture_"+i+"',"+i+",0,3,0);").join("\n");
  const current=readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8");
  const planRespond=()=>({candidates:[{type:"interest",pursuit:"Explore",evidence:"Garden exists"}],
    selected:{type:"interest",goal:"Explore the garden",why:"Observe",successCriteria:["An observation"],firstStep:"Travel",completionProof:null}});
  const report=await compare({sql:twelve,capturedAt,testConfig:current,decisions:34,planRespond,respond:(payload,n)=>{
    const context=JSON.parse(payload.input.findLast(m=>m.role==="user").content);
    const physical=choice=>({now:{choice,goal:null,intentDisposition:"keep"},next:[],doneWhen:null,goalAssessment:null});
    if(context.worldEditing){
      if(n===1)return physical({action:"buy_item",itemId:"trowel"});
      if(n===2)return physical({action:"travel_to",x:14,y:12});
      if(n===3)return physical({action:"edit_wildflower_patch",patchId:"wildflowers_001",destination:"north"});
      if(n===4){
        assert.ok(context.perception.wildflowers.some(p=>p[0]==="wildflowers_001"&&p[1]===14&&p[2]===11));
        return physical({action:"travel_to",x:14,y:8});
      }
      if(n===5)return physical({action:"travel_to",x:14,y:11});
    }
    return {now:{action:"remember",text:"Scripted replay only",intentDisposition:"keep"},next:[],doneWhen:null,goalAssessment:null};
  }},"world-editing");
  assert.equal(report.matched,true);
  assert.equal(report.comparable,false,"Scripted replay cannot prove autonomous choice");
  assert.equal(report.control.snapshot,report.candidate.snapshot);
  assert.equal(report.control.decisions,34);
  assert.equal(report.candidate.decisions,34);
  assert.equal(report.control.worldEditing.moves,0);
  assert.equal(report.candidate.worldEditing.moves,1);
  assert.equal(report.candidate.worldEditing.revisitedEdits,1);
  assert.equal(report.candidate.worldEditing.persistedEdits,1);
  assert.equal(report.candidate.worldEditing.finalPatchCount,12);
  assert.equal(report.candidate.worldEditing.repeatEdits,0);
  assert.ok(report.control.plans.length>=2&&report.candidate.plans.length>=2);
});


test("generic action comparison uses one matched capture, both planners and an equal even cap",async()=>{
  const current=readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8");
  await assert.rejects(compare({sql,capturedAt,paidCapPence:3},"generic-actions"),/even positive total pence cap/);
  const seen=[];
  const report=await compare({sql,capturedAt,testConfig:current,decisions:34,
    respond:(payload,n)=>{
      const ctx=JSON.parse(payload.input.findLast(m=>m.role==="user").content);
      const generic=payload.input[0].content[0].text.includes("Use the action vocabulary");
      if(n===1){
        seen.push(generic);
        return {now:{choice:generic?{action:"travel",kind:"tile",x:5,y:5}:{action:"travel_to",x:5,y:5},goal:null,intentDisposition:"keep"},next:[],doneWhen:null,goalAssessment:null};
      }
      return {now:{action:"remember",text:"A scripted observation.",intentDisposition:"keep"},next:[],doneWhen:null,goalAssessment:null};
    }},"generic-actions");
  assert.deepEqual(seen,[false,true]);
  assert.equal(report.matched,true);
  assert.equal(report.comparable,false);
  for(const arm of [report.control,report.candidate]){
    assert.equal(arm.stop,"complete");
    assert.equal(arm.decisions,34);
    assert.ok(arm.plans.length>=2);
    assert.equal(arm.cacheUsage,null,"stubbed usage cannot imply provider cache hits");
    assert.ok(arm.steps.some(s=>s.action==="travel_to"&&s.accepted));
    assert.ok(arm.requests.every(r=>r.prefixHash));
  }
  assert.equal(report.control.actionContract,"legacy");
  assert.equal(report.candidate.actionContract,"generic");
  assert.equal(report.control.snapshot,report.candidate.snapshot);
  assert.ok(report.candidate.prefixVersions<=report.control.prefixVersions);
});

test("actor-only generic replay retains captured live pursuit and makes no fresh planner requests",async()=>{
  const current=readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8");
  const active={status:"active",startedAt:Date.parse(capturedAt),expiresAt:Date.parse(capturedAt)+3600000,baselineId:999,receipts:[],
    selected:{type:"interest",goal:"Observe garden",why:"Learn from the world",successCriteria:["Make an observation"],firstStep:"Inspect an object",completionProof:null}};
  const snapshot=sql+"\nUPDATE world SET state=json_set(state,'$.hourlyPlanning',json('"+JSON.stringify(active)+"'));";
  const report=await compare({sql:snapshot,capturedAt,testConfig:current,decisions:3,
    planRespond:()=>{assert.fail("actor-only replay must never request a new hourly plan");},
    respond:payload=>{
      const ctx=JSON.parse(payload.input.findLast(m=>m.role==="user").content);
      assert.equal(ctx.hourlyPursuit?.goal,"Observe garden");
      return {now:{action:"remember",text:"Scripted observation",intentDisposition:"keep"},next:[],doneWhen:null,goalAssessment:null};
    }},"generic-actor");
  assert.equal(report.matched,true);
  for(const arm of [report.control,report.candidate]){
    assert.equal(arm.stop,"complete");
    assert.equal(arm.decisions,3);
    assert.equal(arm.plans.length,0);
    assert.equal(arm.plannerCalls.length,0);
    assert.equal(arm.plannerMode,"captured_plan_no_new_planner");
    assert.equal(arm.capturedActivePursuit,true);
  }
});
