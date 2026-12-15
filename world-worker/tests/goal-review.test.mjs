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
