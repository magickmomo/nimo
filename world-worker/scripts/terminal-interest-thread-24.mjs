import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {execFileSync} from "node:child_process";
import {isolatedWorld} from "./isolated-world.mjs";
import {replay,allowance} from "./production-replay.mjs";

const capturedAt="2026-12-17T16:36:07.000Z";
const recentSave="2026-12-17T16:33:23.531Z";
const offline=process.argv[2]==="--offline";
assert.ok(offline||process.argv[2]==="--paid");
function reconstructedStart(){
  const scratch=mkdtempSync(join(tmpdir(),"nimo-terminal-replay-"));
  const {sqlite:db}=isolatedWorld();
  try {
    // Archive 23005: no goal or journey, at displayed (8,11), 64% full,
    // empty fruit compartment, three coins, sketchbook owned, one bag slot free.
    // Flower/seed mix and unobserved world fields are fixture defaults; no
    // historical private source files, notes, visitor text or memories copied.
    db.prepare("UPDATE world SET next_tick=?,state=json_set(state,'$.lastTick',?,'$.currentGoal',NULL,'$.boundedGoal',NULL,'$.emotions.hunger',0.36,'$.emotions.curiosity',0.79)")
      .run(capturedAt,capturedAt);
    db.exec("UPDATE world_position SET x=7,y=10; INSERT INTO garden_inventory(kind,water_units) VALUES('watering_can',3),('crop',0),('crop',0),('crop',0),('crop',0); INSERT INTO wildflower_inventory(kind) VALUES('wildflower'),('wildflower'),('flower_seed');");
    db.prepare("UPDATE vending_state SET coins=3,inspected_at=?").run(capturedAt);
    db.prepare("INSERT OR REPLACE INTO nimo_sketchbook VALUES(1,?,'replay')").run(capturedAt);
    [1,2,1,2,1].forEach((stock,i)=>db.prepare("UPDATE world_food_trees SET seen_fruit=fruit,last_seen_stock=?,stock=?,last_inspected_at=?,regrow_at=? WHERE id=?")
      .run(stock,stock,capturedAt,Date.parse(capturedAt)+300000,"tree_00"+(i+1)));
    db.prepare("INSERT INTO events(kind,action,created_at,content) VALUES('tool','TERMINAL_DRAFT_SAVED',?,'A private code draft was saved at Terminal for review. Nothing was run or published.')").run(recentSave);
    const path=join(scratch,"start.sqlite");
    db.prepare("VACUUM INTO ?").run(path);
    return execFileSync("python3",["-c","import sqlite3,sys; print(chr(10).join(sqlite3.connect(sys.argv[1]).iterdump()))",path],{encoding:"utf8"});
  }finally{db.close();rmSync(scratch,{recursive:true,force:true});}
}
try {
  const sql=reconstructedStart(),budget=offline?null:allowance(10);
  const matrix=[];
  for(const arm of ["evidence-goals","interest-thread"]){
    const result=await replay({sql,capturedAt,arm,decisions:24,
      ...(offline?{respond:(p,n)=>{
        const context=JSON.parse(p.input.at(-1).content);
        const enabled=true,thread=arm==="interest-thread";
        assert.equal(p.tools[0].parameters.required.includes("interestThread"),thread);
        assert.equal(p.tools[0].parameters.required.includes("goalOrigin"),enabled);
        if(n===1){
          assert.equal(context.currentIntention,null);
          assert.equal(context.needsPercent.fullness,64);
          assert.equal(context.garden.bagSlotsFree,1);
          assert.deepEqual(context.perception.position,{x:8,y:11});
          assert.ok(context.availability.availableHere.includes("write_code_draft"));
          assert.equal(Boolean(context.goalOpportunities?.some(e=>e.observation==="Saved a private draft at the Terminal.")),enabled);
          assert.equal(Boolean(context.interestChoice?.operations.includes("save")),thread);
        }
        return {now:{action:"remember",text:"Offline probe",intentDisposition:"keep"},next:[],doneWhen:null,goalOrigin:null,...(thread?{interestThread:null}:{})};
      }}:{paidCapPence:10,sharedAllowance:budget})});
    if(offline)assert.equal(result.stop,"complete");
    matrix.push(result);
    if(["cap","unsettled","unsupported_request"].includes(result.stop))break;
  }
  if(matrix.length===2)assert.equal(matrix[0].snapshot,matrix[1].snapshot);
  function summarize({requests,steps,...rest}){
    return {...rest,goalChoices:steps.filter(s=>s.newGoal).length,groundedGoalChoices:steps.filter(s=>s.groundedGoal).length,
      goalsCompleted:steps.filter(s=>s.goalResult==="completed").length,goalsStalled:steps.filter(s=>s.goalResult==="stalled").length,
      interestReviews:steps.filter(s=>s.interest).map(s=>[s.interest,s.receipt]),
      bagCyclePairs:steps.filter((s,i)=>s.receipt==="FLOWERS_PICKED"&&steps[i-1]?.receipt==="FLOWER_DISCARDED").length,
      actionSequence:steps.map(s=>[s.action,s.receipt,...(s.goalResult?[s.goalResult]:[])]),
      usage:{maximumInput:Math.max(0,...requests.map(r=>r.input??0)),input:requests.reduce((n,r)=>n+(r.input??0),0),cached:requests.reduce((n,r)=>n+(r.cached??0),0)}};
  }

  process.stdout.write(JSON.stringify({mode:offline?"scripted":"model",reconstructed:true,sourceDecision:23005,capturedAt,capPence:offline?0:10,
    totalMicroGBP:budget?.total??0,matrix:matrix.map(summarize)},null,2)+"\n");
}catch(error){
  console.error(error?.name==="AssertionError"?"Replay fixture assertion failed.":"Isolated replay could not finish.");
  process.exitCode=1;
}
