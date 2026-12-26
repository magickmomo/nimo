import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
const {outputFiles}=await build({entryPoints:[new URL("../src/decision/goal-review.ts",import.meta.url).pathname],bundle:true,write:false,platform:"node",format:"esm"});
const {goalReviewTrigger,validateGoalReview,resolveGoalReview}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));
const state={criteria:"Record a verified contrast.",reviewedAt:10,lastAssessment:null};
const goal="Find a compelling view";
const attempt={tick:11,intentionSince:6,action:"inspect",status:"observed",eventId:42,effect:{kind:"inspection",comparison:"changed"}};
const progress={since:6,attempts:[attempt]};
test("goal assessment starts on evidence or stalled turns, not every action",()=>{
  assert.equal(goalReviewTrigger(goal,state,{...progress,attempts:[]},11),null);
  assert.equal(goalReviewTrigger(goal,state,progress,11),"new_verified_outcome");
  assert.equal(goalReviewTrigger(goal,state,{...progress,attempts:[]},13),"three_attempts_since_review");
  assert.equal(goalReviewTrigger(goal,undefined,progress,11),"define_criteria");
  assert.equal(goalReviewTrigger(null,undefined,progress,11),null);
});
test("a due review cannot be skipped or close on a fabricated citation",()=>{
  const done={doneWhen:null,goalAssessment:{status:"met",nextEvidence:null,evidenceIds:[42]}};
  const ids=new Set([42]);
  assert.throws(()=>validateGoalReview({...done,goalAssessment:null},goal,goal,"new_verified_outcome",state,ids));
  assert.throws(()=>validateGoalReview(done,goal,goal,"new_verified_outcome",state,new Set([123])));
  assert.throws(()=>validateGoalReview({...done,doneWhen:"Change the original criteria"},goal,goal,"new_verified_outcome",state,ids));
  assert.equal(validateGoalReview(done,goal,goal,"new_verified_outcome",state,ids).assessment.status,"met");
});
test("unfinished goals require a concrete missing-evidence field",()=>{
  const v={doneWhen:null,goalAssessment:{status:"unmet",nextEvidence:null,evidenceIds:[42]}};
  assert.throws(()=>validateGoalReview(v,goal,goal,"new_verified_outcome",state,new Set([42])));
  v.goalAssessment.nextEvidence="See if the light changes from another vantage point.";
  assert.equal(validateGoalReview(v,goal,goal,"new_verified_outcome",state,new Set([42])).assessment.status,"unmet");
});

test("invalid assessment preserves a valid action's goal and defers review",()=>{
  const args={doneWhen:null,goalAssessment:{status:"met",nextEvidence:null,evidenceIds:[99]}};
  const r=resolveGoalReview(args,goal,null,"new_verified_outcome",state,new Set([42]),"complete");
  assert.equal(r.goal,goal);
  assert.equal(r.keepUpdate,false);
  assert.equal(r.review.dropped,"invalid_review");
});
test("completion needs evidence against already-stored criteria",()=>{
  const args={doneWhen:"Record one comparison.",goalAssessment:{status:"met",nextEvidence:null,evidenceIds:[42]}};
  const initial=resolveGoalReview(args,goal,goal,"define_criteria",undefined,new Set([42]),undefined);
  assert.equal(initial.goal,goal);
  assert.equal(initial.review.criteria,"Record one comparison.");
  assert.equal(initial.review.dropped,"completion_unconfirmed");
  const later=resolveGoalReview({...args,doneWhen:null},goal,goal,"new_verified_outcome",{...state,criteria:initial.review.criteria},new Set([42]),undefined);
  assert.equal(later.goal,null);
});

const {completionReceiptAfter,goalReviewPilotActive}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));
test("a final action cannot close the goal until its committed outcome is cited",()=>{
  const finalGoal="Finish and hang the sketch";
  const ids=new Set([42,43]);
  const args={doneWhen:null,goalAssessment:{status:"met",nextEvidence:null,evidenceIds:[42]}};
  const pending=resolveGoalReview(args,finalGoal,finalGoal,"new_verified_outcome",state,ids,undefined,"hang_artwork");
  assert.equal(pending.goal,finalGoal);
  assert.equal(pending.review.deferCompletion,true);
  const failed=completionReceiptAfter(undefined,true,"hang_artwork",true,99,[42]);
  assert.deepEqual(failed,{action:"hang_artwork",outcome:"failed",eventId:null,requiresOutcome:true,basisEvidenceIds:[42]});
  const unchanged=completionReceiptAfter(failed,false,"travel_to",false,43);
  assert.equal(unchanged,failed);
  assert.equal(resolveGoalReview(args,finalGoal,null,"review_committed_action",{...state,completionReceipt:failed},ids,"complete").goal,finalGoal);
  const verified=completionReceiptAfter(failed,false,"hang_artwork",false,43);
  assert.equal(resolveGoalReview(args,finalGoal,null,"review_committed_action",{...state,completionReceipt:verified},ids,"complete").goal,finalGoal);
  args.goalAssessment.evidenceIds=[42,43];
  assert.equal(resolveGoalReview(args,finalGoal,null,"review_committed_action",{...state,completionReceipt:verified},ids,"complete").goal,null);
});

import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
const {GALLERY_WALL}=await importTypeScript(new URL("../../shared/world-model/gallery-wall.ts",import.meta.url));

for(const failed of [false,true])test("tick keeps the goal open until a "+(failed?"failed":"successful")+" gallery outcome is reviewed",async t=>{
  const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
  sqlite.prepare("UPDATE world_position SET x=?,y=?").run(GALLERY_WALL.x,GALLERY_WALL.y+1);
  sqlite.exec("INSERT INTO nimo_sketchbook VALUES(1,'2026-12-14','fixture'); INSERT INTO nimo_sketches(title,intention,status,stroke_count,strokes_json) VALUES('Study','Finish and hang','finished',1,'[]'); INSERT INTO events(id,kind,action,content) VALUES(42,'tool','SKETCH_FINISHED','Finished sketch #1.');");
  const aim="Finish and hang the study";
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?,'$.tickCount',10,'$.intentionProgress',json(?),'$.experimentGoalReview',json(?))")
    .run(aim,JSON.stringify({since:8,lastTransition:null,attempts:[{tick:10,action:"finish_sketch",status:"observed",eventId:42,outcome:"Finished sketch #1",intentionSince:8}]}),
      JSON.stringify({criteria:aim,reviewedAt:8,lastAssessment:null}));
  let turns=0;
  const env={DB,OPENAI_MODEL:"gpt-6-luna",OPENAI_API_KEY:"offline",EXPERIMENT_GOAL_REVIEW:"true",STABLE_TRAVEL_PILOT:"true",ACTION_SEQUENCES:"true",
    INTEGRATED_ACTION_QUEUE:"true",FAST_ACTION_QUEUE:"true",INTENTION_PROGRESS:"true",EVIDENCE_IDS_IN_CONTEXT:"true",STRUCTURED_THINKING:"true",COMPACT_CONTEXT:"true"};
  t.mock.method(globalThis,"fetch",async(_url,init)=>{
    const c=JSON.parse(JSON.parse(init.body).input.split("\n\n")[1]);
    const ids=c.citableEvidence.intention;
    let now,evidenceIds;
    if(++turns===1){
      assert.ok(ids.includes(42));evidenceIds=[42];
      now={choice:{action:"display",kind:"artwork",target:1},goal:null,intentDisposition:"keep"};
      if(failed)sqlite.exec("UPDATE nimo_sketches SET status='drawing' WHERE id=1");
    }else{
      const receipt=c.goalCompletion.completionReceipt;
      assert.equal(receipt.outcome,failed?"failed":"verified");
      if(!failed)assert.ok(ids.includes(receipt.eventId));
      evidenceIds=failed?[42]:[receipt.eventId];
      now={action:"update_intention",operation:"complete",goal:null,reason:"Assess the latest committed outcome.",evidenceEventIds:evidenceIds};
    }
    return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({
      now,next:[],doneWhen:null,goalAssessment:{status:"met",dependsOnAction:turns===1,nextEvidence:null,evidenceIds},
    })}]});
  });
  const {tick}=await loadWorldWorker();
  const current=()=>JSON.parse(sqlite.prepare("SELECT state FROM world").get().state);
  assert.equal((await tick(env,true)).status,"ok",sqlite.prepare("SELECT content FROM events WHERE action='ERROR' ORDER BY id DESC LIMIT 1").get()?.content);
  assert.equal(current().currentGoal,aim);
  assert.equal(current().experimentGoalReview.completionReceipt.outcome,failed?"failed":"verified");
  assert.equal(sqlite.prepare("SELECT count(*) n FROM nimo_gallery_wall").get().n,failed?0:1);
  assert.equal((await tick(env,true)).status,"ok",sqlite.prepare("SELECT content FROM events WHERE action='ERROR' ORDER BY id DESC LIMIT 1").get()?.content);
  assert.equal(current().currentGoal,failed?aim:null);
});


test("live goal review has both an automatic cutoff and a pilot off switch",()=>{
  const until="2026-12-15T22:00:00Z";
  assert.equal(goalReviewPilotActive(true,until,new Date("2026-12-15T11:10:00Z")),true);
  assert.equal(goalReviewPilotActive(true,until,new Date(until)),false);
  assert.equal(goalReviewPilotActive(false,until,new Date("2026-12-15T11:10:00Z")),false);
  assert.equal(goalReviewPilotActive(true,undefined,new Date("2026-12-15T11:10:00Z")),false);
});

test("an unrelated verified project receipt does not veto an explicit goal close using independent evidence",()=>{
  const aim="Find a reliable food source";
  const meal=18431, pause=18432, failed=18409;
  const ids=new Set([meal,pause,failed]);
  const success=new Set([meal,pause]);
  const make=(id)=>({doneWhen:null,goalAssessment:{status:"met",nextEvidence:null,evidenceIds:[id]}});
  for(const basis of [undefined,[failed]]){
    const review={...state,criteria:"Verify that the collected fruit provides nourishment.",
      completionReceipt:{action:"update_project",outcome:"verified",eventId:pause,basisEvidenceIds:basis}};
    assert.equal(resolveGoalReview(make(meal),aim,null,"review_committed_action",review,ids,"complete",undefined,success).goal,null);
    assert.equal(resolveGoalReview(make(meal),aim,aim,"review_committed_action",review,ids,undefined,undefined,success).goal,aim);
    assert.equal(resolveGoalReview(make(failed),aim,null,"review_committed_action",review,ids,"complete",undefined,success).goal,aim);
    assert.equal(resolveGoalReview(make(999999),aim,null,"review_committed_action",review,ids,"complete",undefined,success).goal,aim);
  }
});

test("tick closes the completed food goal without citing a later project pause",async t=>{
  const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
  const aim="Find a reliable food source to address declining fullness";
  sqlite.exec("INSERT INTO events(id,kind,action,content) VALUES(18431,'tool','EAT_OK','Ate amber fruit. Fullness 57% → 92% (+35 percentage points).'),(18432,'tool','PROJECT_UPDATED','Updated project #2 to paused');");
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?,'$.tickCount',10,'$.intentionProgress',json(?),'$.experimentGoalReview',json(?))")
    .run(aim,JSON.stringify({since:8,lastTransition:null,attempts:[{tick:9,action:"eat_fruit",status:"observed",eventId:18431,outcome:"Fullness rose by 35",intentionSince:8}]}),
      JSON.stringify({criteria:"Confirm a collected fruit is nourishing.",reviewedAt:8,lastAssessment:null,
        completionReceipt:{action:"update_project",outcome:"verified",eventId:18432}}));
  const env={DB,OPENAI_MODEL:"gpt-6-luna",OPENAI_API_KEY:"offline",EXPERIMENT_GOAL_REVIEW:"true",STABLE_TRAVEL_PILOT:"true",ACTION_SEQUENCES:"true",
    INTEGRATED_ACTION_QUEUE:"true",FAST_ACTION_QUEUE:"true",INTENTION_PROGRESS:"true",EVIDENCE_IDS_IN_CONTEXT:"true",STRUCTURED_THINKING:"true",COMPACT_CONTEXT:"true"};
  let calls=0;
  t.mock.method(globalThis,"fetch",async(_url,init)=>{
    calls++;
    const c=JSON.parse(JSON.parse(init.body).input.split("\n\n")[1]);
    assert.equal(c.goalCompletion.completionReceipt.eventId,18432);
    assert.ok(c.citableEvidence.intention.includes(18431));
    return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({
      now:{action:"update_intention",operation:"complete",goal:null,reason:"The meal increased fullness.",evidenceEventIds:[18431]},
      next:[],doneWhen:null,goalAssessment:{status:"met",nextEvidence:null,evidenceIds:[18431]},
    })}]});
  });
  const {tick}=await loadWorldWorker();
  assert.equal((await tick(env,true)).status,"ok");
  assert.equal(calls,1);
  const world=JSON.parse(sqlite.prepare("SELECT state FROM world").get().state);
  assert.equal(world.currentGoal,null);
  assert.deepEqual(world.intentionProgress.lastTransition.evidenceEventIds,[18431]);
});

for(const travel of [false,true])test("a verified meal closes its goal alongside "+(travel?"inserted travel":"a paused project edit"),async t=>{
  const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
  const goal="Find a reliable food source to address declining fullness";
  sqlite.exec(`UPDATE world_position SET x=4,y=4; UPDATE vending_state SET coins=20; INSERT INTO nimo_projects(id,title,objective,next_step,status) VALUES
    (2,'Mystery box','Wait for clarification','Amber fruit restored fullness','paused');
    INSERT INTO events(id,kind,action,content) VALUES
    (18450,'tool','PICK_OK','Picked amber fruit.'),
    (18451,'tool','EAT_OK','Ate amber fruit. Fullness 84.23% → 100%.'),
    (18453,'tool','PROJECT_UPDATED','Updated project #2 to paused');`);
  const evidenceIds=[18450,18451];
  const attempts=evidenceIds.map((eventId,i)=>({tick:9+i,action:i?"eat_fruit":"pick_fruit",status:"observed",eventId,intentionSince:8}));
  const review={criteria:"Collect fruit and confirm it is edible.",reviewedAt:8,
    lastAssessment:{status:"unmet",nextEvidence:"Pick fruit.",evidenceIds:[]},
    completionReceipt:{action:"update_project",outcome:"verified",eventId:18453,basisEvidenceIds:evidenceIds}};
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?,'$.tickCount',11,'$.intentionProgress',json(?),'$.experimentGoalReview',json(?))")
    .run(goal,JSON.stringify({since:8,lastTransition:null,attempts}),JSON.stringify(review));
  const env={DB,OPENAI_MODEL:"gpt-6-luna",OPENAI_API_KEY:"offline",EXPERIMENT_GOAL_REVIEW:"true",STABLE_TRAVEL_PILOT:"true",ACTION_SEQUENCES:"true",
    INTEGRATED_ACTION_QUEUE:"true",FAST_ACTION_QUEUE:"true",INTENTION_PROGRESS:"true",EVIDENCE_IDS_IN_CONTEXT:"true",STRUCTURED_THINKING:"true",COMPACT_CONTEXT:"true"};
  t.mock.method(globalThis,"fetch",async(_url,init)=>{
    const c=JSON.parse(JSON.parse(init.body).input.split("\n\n")[1]);
    assert.equal(c.projects[0].next_step,undefined);
    assert.ok(evidenceIds.every(id=>c.citableEvidence.intention.includes(id)));
    return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({
      now:{choice:travel?{action:"ask",target:"oracle",question:"Why do leaves change colour?"}:{action:"project",operation:"update",target:2,nextStep:"Wait for clarification",progressNote:"Still waiting",status:"paused"},goal:null,intentDisposition:"keep"},
      next:[],doneWhen:null,goalAssessment:{status:"met",dependsOnAction:false,nextEvidence:null,evidenceIds},
    })}]});
  });
  const {tick}=await loadWorldWorker();
  assert.equal((await tick(env,true)).status,"ok");
  const world=JSON.parse(sqlite.prepare("SELECT state FROM world").get().state);
  assert.equal(world.currentGoal,null);
  assert.equal(world.experimentGoalReview,null);
  assert.equal(world.intentionProgress.lastTransition.operation,"complete");
  assert.deepEqual(world.intentionProgress.lastTransition.evidenceEventIds,evidenceIds);
  if(travel){
    assert.equal(world.actionSequence.remaining[0].name,"ask_oracle");
    return;
  }
  assert.equal(world.intentionProgress.attempts.at(-1).status,"unverified");
  assert.equal(sqlite.prepare("SELECT action FROM events ORDER BY id DESC LIMIT 1").get().action,"PROJECT_NOTES_EDITED");
});

test("repeating identical project notes preserves the timestamp, real transitions still count",async t=>{
  const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
  const {updateProject}=await importTypeScript(new URL("../src/projects.ts",import.meta.url));
  sqlite.exec("INSERT INTO nimo_projects(id,title,objective,next_step,progress_note,status,updated_at) VALUES(2,'Test','Research','Wait','Pending','paused','original')");
  assert.equal((await updateProject(DB,2," Wait ","Pending","paused")).action,"PROJECT_UNCHANGED");
  assert.equal(sqlite.prepare("SELECT updated_at FROM nimo_projects").get().updated_at,"original");
  assert.equal((await updateProject(DB,2,"Read","Ready","active")).action,"PROJECT_UPDATED");
  assert.equal(sqlite.prepare("SELECT status FROM nimo_projects").get().status,"active");
});

test("a second tool cannot turn stale, failed or invented evidence into completion",()=>{
  const resolve=(id,receipt)=>resolveGoalReview({doneWhen:null,goalAssessment:{
    status:"met",dependsOnAction:false,nextEvidence:null,evidenceIds:[id]}},goal,goal,
    "review_committed_action",{...state,completionReceipt:receipt},new Set([42,43,44]),
    undefined,"travel_to_object",new Set([42,44]));
  const pending=completionReceiptAfter(undefined,true,"hang_artwork",false,null,[42]);
  const failed=completionReceiptAfter(pending,false,"hang_artwork",true,null);
  const verified=completionReceiptAfter(failed,false,"hang_artwork",false,44);
  for(const receipt of [pending,failed,verified]){
    for(const id of [42,43,999])assert.equal(resolve(id,receipt).goal,goal);
  }
  assert.equal(resolve(44,verified).goal,null);
});
