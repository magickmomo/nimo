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

import {validateAudit} from "../scripts/goal-auditor.mjs";
const note={objective:"Save my private note",doneWhen:"The record is saved."};
const write=()=>({newGoal:note,now:{choice:{action:"write_document",path:"record.txt",content:"private sentinel"},
  intentDisposition:"keep"},next:[]});
const verdict=(id)=>({status:"completed",ids:[id],missing:null});
const facts=p=>JSON.parse(p.input.split("\n").at(-1));

test("single-action completion needs no intention tool and no additional Nimo turn",async()=>{
  let request,review,trace;
  const result=await replay({sql,capturedAt,arm:"auditor",decisions:1,respond:r=>{request=r;return write();},
    assess:p=>{review=p;return verdict(facts(p).events[0].id);},privateTrace:data=>trace=data});
  assert.equal(result.decisions,1);
  assert.equal(result.verifiedCycles,1);
  assert.equal(result.goals.started,1);
  assert.equal(result.goals.completed,1);
  assert.deepEqual(result.cycles[0].evidence,["write_document"]);
  assert.equal(result.accepted,1);
  assert.equal(request.tools[0].parameters.properties.goalAssessment,undefined);
  assert.ok(!JSON.stringify(request.tools).includes("update_intention"));
  assert.equal(review.tools.length,1);
  assert.equal(review.tools[0].name,"assess");
  assert.equal(facts(review).goal.objective,note.objective);
  assert.ok(!review.input.includes("private sentinel"));
  assert.equal(trace[0].goal.doneWhen,note.doneWhen);
  assert.ok(!JSON.stringify(result).includes(note.objective));
});

test("failed or fabricated evidence cannot close a goal",async()=>{
  const events=[{id:8}];
  for(const ids of [[],[9],[8,8],[8,999]]){
    assert.equal(validateAudit({...verdict(8),ids},events).status,"uncertain");
  }
  const r=await replay({sql,capturedAt,arm:"feedback",decisions:1,respond:write,assess:()=>verdict(999999)});
  assert.equal(r.verifiedCycles,0);
  assert.equal(r.verdicts.uncertain,1);
  const failed=await replay({sql,capturedAt,arm:"auditor",decisions:1,respond:()=>({
    ...write(),now:{choice:{action:"read_document",path:"absent.txt"},intentDisposition:"keep"}
  }),assess:()=>assert.fail("Failure cannot supply evidence")});
  assert.equal(failed.verifiedCycles,0);
  assert.equal(failed.auditCalls,0);
});

test("current goal survives unrelated receipts and only feedback arm reports stagnation",async()=>{
  for(const arm of ["auditor","feedback"]){
    let calls=0;
    const contexts=[];
    const result=await replay({sql,capturedAt,arm,decisions:5,respond:(req,i)=>{
      contexts.push(JSON.parse(req.input.split("\n\n")[1]));
      if(i===1)return write();
      return {now:{action:"remember",text:"Thinking.",intentDisposition:"keep"},next:[],newGoal:null};
    },assess:()=>{calls++;return {status:"unrelated",ids:[],missing:null};}});
    assert.equal(calls,1);
    assert.equal(contexts[4].currentIntention,note.objective);
    assert.equal(contexts[4].goalCompletion.observation?.status,arm==="feedback"?"stalled":undefined);
    assert.equal(result.goals.completed,0);
  }
});

test("embedded arm retains self assessment and same-turn goal creation",async()=>{
  const r=await replay({sql,capturedAt,arm:"embedded",decisions:2,respond:(req,i)=>{
    if(i===1)return {...write(),goalAssessment:null};
    const c=JSON.parse(req.input.split("\n\n")[1]);
    return {newGoal:null,now:{action:"remember",text:"Done",intentDisposition:"keep"},next:[],
      goalAssessment:{status:"met",dependsOnAction:false,evidenceIds:[c.intentionProgress.attempts.at(-1).eventId],nextEvidence:null}};
  }});
  assert.equal(r.verifiedCycles,1);
  assert.equal(r.goals.completed,1);
});

test("inserted travel alone does not establish the queued Oracle result",async()=>{
  const receipts=[];
  const r=await replay({sql,capturedAt,arm:"auditor",decisions:1,respond:()=>({
    newGoal:{objective:"Learn about plants",doneWhen:"Receive an explanation."},
    now:{choice:{action:"ask_oracle",question:"What makes leaves green?"},intentDisposition:"keep"},next:[]}),
    assess:p=>{receipts.push(facts(p).events.at(-1));return {status:"waiting",ids:[],missing:"Explanation"};}});
  assert.deepEqual(receipts.map(e=>e.event),["TRAVEL_OK","ORACLE_ASK"]);
  assert.match(receipts[1].result,/pending/);
  assert.equal(r.goals.completed,0);
  assert.equal(r.decisions,1);
});

test("two independent Luna requests share one replay cap and the same rates",async t=>{
  const old=process.env.OPENAI_API_KEY;
  t.after(()=>{if(old===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=old;});
  process.env.OPENAI_API_KEY="mock";
  const names=[];
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    const req=JSON.parse(init.body),name=req.tools[0].name;
    names.push(name);
    const args=name==="decide_turn"?write():verdict(facts(req).events.at(-1).id);
    return Response.json({output:[{type:"function_call",name,arguments:JSON.stringify(args)}],
      usage:{input_tokens:1000,output_tokens:40}});
  });
  const r=await replay({sql,capturedAt,arm:"auditor",decisions:1,paidCapPence:1});
  assert.equal(r.stop,"complete");
  assert.deepEqual(names,["decide_turn","assess"]);
  assert.equal(r.auditCost,150);
  assert.equal(r.microGBP,300);
  assert.equal(r.verifiedCycles,1);
});

test("an unconfirmed call retains its reservation before the next arm",async t=>{
  const old=process.env.OPENAI_API_KEY;
  t.after(()=>{if(old===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=old;});
  process.env.OPENAI_API_KEY="mock";
  let attempts=0;
  t.mock.method(globalThis,"fetch",async()=>{
    attempts++;
    return Response.json({error:"unavailable"},{status:503});
  });
  const sharedBudget=allowance(0.80);
  const options={sql,capturedAt,decisions:1,sharedBudget,paidCapPence:0.80};
  const first=await replay(options);
  const second=await replay({...options,arm:"embedded"});
  assert.equal(first.errors.http_503,1);
  assert.equal(first.errors.unsettled,1);
  assert.ok(first.microGBP>0);
  assert.equal(second.stop,"cap");
  assert.equal(second.microGBP,0);
  assert.equal(attempts,1);
});
