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
    const event=db.prepare("INSERT INTO events(kind,action,created_at,content) VALUES('tool',?,?,?)");
    const source=Number(event.run("TERMINAL_DRAFT_SAVED",recentSave,"A private code draft was saved at Terminal for review.").lastInsertRowid);
    event.run("WRITE_OK","2026-12-17T16:34:02.000Z","WRITE OK: garden note saved.");
    event.run("INSPECT_OK","2026-12-17T16:35:02.000Z","Inspected tree_004. Saw two amber fruits.");
    // Deliberately synthetic, matched interest and trigger: this test is about exposure, not discovery.
    db.prepare("UPDATE world SET state=json_set(state,'$.tickCount',3,'$.interestThread',json(?))")
      .run(JSON.stringify({topic:"Finding food without wasted trips",question:"How could I use what I know about tree stock before I set out?",
        revisitOn:"INSPECT_OK",sourceEventId:source,cursor:source,updatedTick:1}));
    const path=join(scratch,"start.sqlite");
    db.prepare("VACUUM INTO ?").run(path);
    return execFileSync("python3",["-c","import sqlite3,sys; print(chr(10).join(sqlite3.connect(sys.argv[1]).iterdump()))",path],{encoding:"utf8"});
  }finally{db.close();rmSync(scratch,{recursive:true,force:true});}
}

const passive={now:{action:"remember",text:"Continue independently.",intentDisposition:"keep"},next:[],doneWhen:null,goalOrigin:null,interestThread:null};
function probe(caseName){
  return (payload,n)=>{
    const context=JSON.parse(payload.input.at(-1).content);
    const opening=context.interestChoice?.opening;
    assert.equal(Boolean(opening),caseName!=="hidden"&&n===1);
    if(caseName!=="resume"||n!==1)return passive;
    const slug="stock-comparison-probe", goal="Save one stock comparison draft";
    return {now:{action:"write_code_draft",slug,indexHtml:"<h1>Tree stock comparison</h1>",readme:"Offline probe.",
      stylesheet:null,script:null,goal,intentDisposition:"keep"},next:[],
      doneWhen:{outcomes:["code_draft"],targets:[slug],stopAfter:4,at:null},goalOrigin:null,
      interestThread:{operation:"resume",sourceEventId:opening.eventId,topic:null,question:null,revisitOn:null}};
  };
}

try{
  const sql=reconstructedStart(), budget=offline?null:allowance(5);
  const cases=offline?["hidden","decline","resume"]:["hidden","shown"];
  const results=[];
  for(const caseName of cases){
    const arm=caseName==="hidden"?"interest-opening-hidden":"interest-thread";
    const r=await replay({sql,capturedAt,arm,decisions:offline?3:6,
      ...(offline?{respond:probe(caseName)}:{paidCapPence:5,sharedAllowance:budget})});
    const offered=r.requests.filter(x=>x.interestOpeningOffered);
    const transitions=r.steps.filter(s=>s.interest).map(s=>s.interest);
    if(offline){
      assert.equal(r.stop,"complete");
      assert.equal(offered.length,caseName==="hidden"?0:1);
      assert.equal(r.rejected,0);
      assert.deepEqual(transitions,caseName==="resume"?["resumed_completed"]:[]);
      if(caseName==="resume")assert.equal(r.milestones.codeSaved,1);
    }
    results.push({case:caseName,stop:r.stop,decisions:r.decisions,snapshot:r.snapshot,
      offered:offered.map(x=>({decision:r.requests.indexOf(x)+1,response:x.interestChoice??null,status:x.status})),
      transitions,actions:r.steps.map(s=>[s.action,s.receipt]),milestones:r.milestones,
      rejected:r.rejected,goalsCompleted:r.steps.filter(s=>s.goalResult==="completed").length,microGBP:r.microGBP});
    if(["cap","unsettled","unsupported_request"].includes(r.stop))break;
  }
  assert.ok(results.every(r=>r.snapshot===results[0].snapshot));
  process.stdout.write(JSON.stringify({mode:offline?"scripted":"model",syntheticOpening:true,
    capPence:offline?0:5,totalMicroGBP:budget?.total??0,results},null,2)+"\n");
}catch(error){
  console.error(error?.name==="AssertionError"?"Opening diagnostic assertion failed: "+String(error.message).slice(0,350):"Isolated opening diagnostic failed.");
  process.exitCode=1;
}
