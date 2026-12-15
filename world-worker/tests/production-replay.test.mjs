import assert from "node:assert/strict";
import {test} from "node:test";
import {spawnSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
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
test("50 production decisions preserve capture context, pacing, hunger and privacy",async()=>{
  const first=await replay({sql,capturedAt,decisions:50});
  const second=await replay({sql,capturedAt,decisions:2});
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
  const r=await replay({sql,capturedAt,decisions:1,respond:req=>{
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
  const r=await replay({sql,capturedAt:"2026-12-15T23:00:00Z"});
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
  const opts={sql,capturedAt,decisions:3};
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
  const r=await replay({sql:delayed,capturedAt,decisions:2});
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
  const report=await compare({sql,capturedAt,decisions:30,paidCapPence:3},"no-research-or-code");
  assert.equal(report.control.stop,"complete");
  assert.equal(report.candidate.stop,"cap");
  assert.equal(report.comparable,false);
  assert.ok(report.control.microGBP+report.candidate.microGBP<=30000);
  assert.equal(sent.length,report.control.decisions+report.candidate.decisions);
  assert.equal(sent[0].payload.model,"gpt-6-luna");
  assert.ok(sent[0].payload.input.includes("private sentinel"));
  assert.ok(!JSON.stringify(report).includes("private sentinel"));
});

for(const arm of ["control","optional","required","reflective"])test("goal cycle evidence on "+arm,async()=>{
  const prompts=[];
  const r=await replay({sql,capturedAt,arm,decisions:3,respond:req=>{
    const c=JSON.parse(req.input.split("\n\n")[1]);
    prompts.push(req);
    if(prompts.length===1)return {now:{action:"update_intention",operation:"set",goal:"Make a note",reason:"Record a detail",evidenceEventIds:[]},
      doneWhen:"The file has been written.",goalAssessment:null,next:[]};
    if(prompts.length===2)return {now:{choice:{action:"write_document",path:"record.txt",content:"Trees"},goal:null,intentDisposition:"keep"},
      doneWhen:null,goalAssessment:{status:"unmet",dependsOnAction:false,nextEvidence:"Write the note",evidenceIds:[]},next:[]};
    const evidenceIds=[c.intentionProgress.attempts.at(-1).eventId];
    return {now:{action:"update_intention",operation:"complete",goal:null,reason:"Saved note",evidenceEventIds:evidenceIds},
      doneWhen:null,goalAssessment:{status:"met",dependsOnAction:false,nextEvidence:null,evidenceIds},next:[]};
  }});
  assert.equal(prompts.length,3);
  assert.deepEqual(r.requests.map(x=>x.changed),[arm!=="control",false,false]);
  assert.equal(prompts[0].tools[0].parameters.properties.now.anyOf.length===1,arm==="required");
  assert.deepEqual(r.cycles,[{start:1,end:3,revision:false,exit:"complete",evidence:["write_document"]}]);
});
